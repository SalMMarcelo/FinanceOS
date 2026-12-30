// Isolamento entre usuários: A cria um pouco de tudo; B tenta ler, listar,
// alterar, excluir e referenciar cada coisa de A. Nada pode vazar nem mudar.
// Rode por scripts/teste-ponta-a-ponta.sh (sobe banco e API descartáveis).
const BASE = process.env.API_URL ?? 'http://localhost:3999/api/v1';
let falhas = 0, oks = 0;
const log = (...a) => console.log(...a);
function check(nome, cond, detalhe) {
  if (cond) { oks++; log(`  ✓ ${nome}`); }
  else { falhas++; log(`  ✗ ${nome}`, detalhe !== undefined ? '→ ' + JSON.stringify(detalhe).slice(0, 300) : ''); }
}

async function req(token, method, path, body) {
  const res = await fetch(BASE + path, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const txt = await res.text();
  let json; try { json = txt ? JSON.parse(txt) : null; } catch { json = txt; }
  return { status: res.status, body: json, txt };
}

async function novoUsuario(nome) {
  const email = `${nome}${Date.now()}${Math.random().toString(36).slice(2, 6)}@ex.com`;
  await req(null, 'POST', '/auth/register', { email, password: 'senha12345', nome });
  const l = await req(null, 'POST', '/auth/login', { email, password: 'senha12345' });
  return { token: l.body.accessToken, refresh: l.body.refreshToken, email };
}

const A = await novoUsuario('Ana');
const B = await novoUsuario('Beto');
const a = (m, p, b) => req(A.token, m, p, b);
const b = (m, p, b2) => req(B.token, m, p, b2);
const criar = async (p, body) => {
  const r = await a('POST', p, body);
  if (r.status >= 400) throw new Error(`setup ${p}: ${r.status} ${r.txt}`);
  return r.body;
};

// ─── A cria um pouco de tudo ─────────────────────────────────────────────────
const contaA = await criar('/accounts', { nome: 'Conta secreta da Ana', tipo: 'corrente', saldoInicial: 12345.67 });
const conta2A = await criar('/accounts', { nome: 'Poupança da Ana', tipo: 'poupanca', saldoInicial: 500 });
const corretoraA = await criar('/accounts', { nome: 'Corretora da Ana', tipo: 'investimento', saldoInicial: 20000 });
const cartaoA = await criar('/cards', { accountId: contaA.id, nome: 'Cartão da Ana', tipo: 'crédito', vencimentoFatura: 10, dataFechamentoFatura: 3 });
const catA = await criar('/categories', { nome: 'Terapia da Ana', tipo: 'despesa', cor: '#123456' });
const txA = await criar('/transactions', { tipo: 'despesa', descricao: 'Consulta médica sigilosa', valor: 777.77, data: '2026-12-15', accountId: contaA.id, categoryId: catA.id });
const prevA = await criar('/transactions', { tipo: 'despesa', descricao: 'Conta futura da Ana', valor: 50, data: '2027-01-20', accountId: contaA.id, confirmada: false });
const compraCartaoA = await criar('/transactions', { tipo: 'despesa', descricao: 'Compra no cartão da Ana', valor: 300, data: '2026-12-20', accountId: contaA.id, cardId: cartaoA.id });
const recA = (await criar('/recurring-rules', { tipo: 'receita', descricao: 'Salário da Ana', valorEstimado: 15000, frequencia: 'mensal', diaDoMes: 5, dataInicio: '2027-01-01', accountId: contaA.id }));
const parcA = await criar('/installments', { descricao: 'Carro da Ana', valorTotal: 60000, numeroParcelas: 48, dataCompra: '2026-12-01', primeiroVencimento: '2027-01-10', accountId: contaA.id, categoryId: catA.id });
const orcA = await criar('/budgets', { categoryId: catA.id, limiteMensal: 1000, mes: 12, ano: 2026 });
const metaA = await criar('/goals', { nome: 'Viagem da Ana', valorAlvo: 30000, dataInicio: '2026-12-01', dataFim: '2027-12-01', categoryId: catA.id });
await criar(`/goals/${metaA.id}/progress`, { valorAdicionado: 1000 });
const movA = await criar('/investments/transactions', { accountId: corretoraA.id, tipo: 'compra', ticker: 'ANA3', tipoAtivo: 'acao', nomeAtivo: 'Ativo da Ana', fonteCotacao: 'manual', quantidade: 100, precoUnitario: 10, data: '2026-12-01' });
// Ativo de cotação automática: o botão "atualizar cotações" do Beto não pode listá-lo.
await criar('/investments/transactions', { accountId: corretoraA.id, tipo: 'compra', ticker: 'BBAS3', tipoAtivo: 'acao', quantidade: 10, precoUnitario: 14, data: '2026-12-02' });
const faturasA = (await a('GET', `/card-invoices?cardId=${cartaoA.id}`)).body;
const faturaA = (Array.isArray(faturasA) ? faturasA : faturasA.data)[0];

const idsDeA = [contaA.id, conta2A.id, corretoraA.id, cartaoA.id, catA.id, txA.id, prevA.id, compraCartaoA.id, recA.id, parcA.id, orcA.id, metaA.id, movA.id, movA.assetId, faturaA.id];
const segredos = ['Conta secreta da Ana', 'Consulta médica sigilosa', 'Terapia da Ana', 'Salário da Ana', 'Carro da Ana', 'Viagem da Ana', 'Ativo da Ana', 'ANA3', '12345.67', '777.77', A.email];
const fotoAntes = JSON.stringify(await Promise.all([
  a('GET', `/accounts/${contaA.id}`), a('GET', `/transactions/${txA.id}`), a('GET', `/recurring-rules/${recA.id}`),
  a('GET', `/installments/${parcA.id}`), a('GET', `/budgets/${orcA.id}`), a('GET', `/goals/${metaA.id}`),
  a('GET', '/investments/positions'), a('GET', `/card-invoices/${faturaA.id}`), a('GET', `/categories/${catA.id}`),
].map(async (p) => (await p).body)));

// B precisa de coisas próprias para tentar misturar com as de A.
const contaB = (await b('POST', '/accounts', { nome: 'Conta do Beto', tipo: 'corrente', saldoInicial: 100 })).body;
const corretoraB = (await b('POST', '/accounts', { nome: 'Corretora do Beto', tipo: 'investimento', saldoInicial: 100 })).body;

const vazou = (r) => {
  const t = r.txt ?? '';
  return [...idsDeA, ...segredos].filter((s) => t.includes(s));
};

// ─── 1. Sem login ────────────────────────────────────────────────────────────
log('\n── Sem login ou com token adulterado');
for (const p of ['/accounts', '/transactions', '/dashboard/summary', '/users/profile', `/accounts/${contaA.id}`]) {
  check(`sem token: GET ${p} → 401`, (await req(null, 'GET', p)).status === 401);
}
{
  const [h, payload, sig] = B.token.split('.');
  const p = JSON.parse(Buffer.from(payload, 'base64url').toString());
  const meA = (await a('GET', '/users/profile')).body;
  const forjado = `${h}.${Buffer.from(JSON.stringify({ ...p, id: meA.id, sub: meA.id, email: A.email })).toString('base64url')}.${sig}`;
  check('token do Beto com o id da Ana trocado no payload → 401', (await req(forjado, 'GET', '/accounts')).status === 401);
  const semAssinatura = `${Buffer.from('{"alg":"none","typ":"JWT"}').toString('base64url')}.${Buffer.from(JSON.stringify({ ...p, id: meA.id })).toString('base64url')}.`;
  check('token alg=none → 401', (await req(semAssinatura, 'GET', '/accounts')).status === 401);
  check('refresh token usado como access token → 401', (await req(B.refresh, 'GET', '/accounts')).status === 401);
}

// ─── 2. Listas e painéis de B não mostram nada de A ──────────────────────────
log('\n── Listas e painéis do Beto');
const listas = [
  '/accounts', '/cards', '/categories', '/transactions?limit=100', '/transactions?limit=100&confirmada=false&ordem=asc',
  `/transactions?accountId=${contaA.id}`, `/transactions?categoryId=${catA.id}`, `/transactions?cardId=${cartaoA.id}`,
  '/recurring-rules', '/installments', '/budgets?mes=12&ano=2026', '/budgets/sugestoes?mes=1&ano=2027', '/goals',
  '/card-invoices', `/card-invoices?cardId=${cartaoA.id}`, '/investments/positions', '/investments/transactions',
  `/investments/transactions?assetId=${movA.assetId}`, '/assets', '/assets?q=ANA', '/alerts', '/users/profile',
  '/dashboard/summary', '/dashboard/chart-categories', '/dashboard/chart-evolution', '/dashboard/projection',
  `/accounts/${contaB.id}/cards`,
];
for (const p of listas) {
  const r = await b('GET', p);
  const v = vazou(r);
  check(`GET ${p} (${r.status}) não traz nada da Ana`, v.length === 0, v);
}
{
  const r = await b('POST', '/investments/cotacoes/atualizar');
  check(`POST /investments/cotacoes/atualizar (${r.status}) não lista ativos da Ana`, !r.txt.includes('BBAS3') && vazou(r).length === 0, r.body);
}
{
  const s = (await b('GET', '/dashboard/summary')).body;
  check('saldo consolidado do Beto = só as contas dele (200)', Math.abs(s.saldoConsolidado - 200) < 0.01, s.saldoConsolidado);
  check('patrimônio investido do Beto = 0', s.patrimonioInvestido === 0, s.patrimonioInvestido);
}

// ─── 3. Ler, alterar e excluir coisas de A pelo id ───────────────────────────
log('\n── Acesso direto pelo id');
const naoAchou = (r) => r.status === 404 || r.status === 403;
const porId = [
  ['GET', `/accounts/${contaA.id}`], ['GET', `/accounts/${contaA.id}/cards`], ['GET', `/cards/${cartaoA.id}`],
  ['GET', `/categories/${catA.id}`], ['GET', `/transactions/${txA.id}`], ['GET', `/recurring-rules/${recA.id}`],
  ['GET', `/installments/${parcA.id}`], ['GET', `/budgets/${orcA.id}`], ['GET', `/goals/${metaA.id}`],
  ['GET', `/goals/${metaA.id}/progress`], ['GET', `/card-invoices/${faturaA.id}`],
  ['PATCH', `/accounts/${contaA.id}`, { nome: 'hackeada' }], ['PATCH', `/cards/${cartaoA.id}`, { nome: 'hackeado' }],
  ['PATCH', `/categories/${catA.id}`, { nome: 'hackeada' }], ['PATCH', `/transactions/${txA.id}`, { valor: 1 }],
  ['PATCH', `/recurring-rules/${recA.id}`, { valorEstimado: 1 }], ['PATCH', `/installments/${parcA.id}`, { descricao: 'hackeado' }],
  ['PATCH', `/budgets/${orcA.id}`, { limiteMensal: 1 }], ['PATCH', `/goals/${metaA.id}`, { nome: 'hackeada' }],
  ['POST', `/transactions/${prevA.id}/confirmar`, {}], ['POST', `/transactions/${txA.id}/desconfirmar`],
  ['POST', `/goals/${metaA.id}/progress`, { valorAdicionado: 1 }],
  ['POST', `/card-invoices/${faturaA.id}/pagar`, { accountId: contaB.id }],
  ['POST', `/card-invoices/${faturaA.id}/desfazer-pagamento`],
  ['POST', `/assets/${movA.assetId}/cotacoes`, { preco: 999 }],
  ['DELETE', `/transactions/${txA.id}`], ['DELETE', `/recurring-rules/${recA.id}`], ['DELETE', `/installments/${parcA.id}`],
  ['DELETE', `/budgets/${orcA.id}`], ['DELETE', `/goals/${metaA.id}`], ['DELETE', `/investments/transactions/${movA.id}`],
  ['DELETE', `/cards/${cartaoA.id}`], ['DELETE', `/categories/${catA.id}`], ['DELETE', `/accounts/${contaA.id}`],
];
for (const [m, p, body] of porId) {
  const r = await b(m, p, body);
  check(`${m} ${p.replace(/[0-9a-f-]{36}/g, ':id')} → ${r.status}`, naoAchou(r) && vazou(r).length === 0, [r.status, vazou(r)]);
}

// ─── 4. Referenciar coisas de A dentro das coisas de B ───────────────────────
log('\n── Usar ids da Ana nos cadastros do Beto');
const recusou = (r) => r.status === 400 || r.status === 404 || r.status === 403;
const refs = [
  ['transação na conta da Ana', '/transactions', { tipo: 'despesa', descricao: 'x', valor: 1, data: '2026-12-20', accountId: contaA.id }],
  ['transação com categoria da Ana', '/transactions', { tipo: 'despesa', descricao: 'x', valor: 1, data: '2026-12-20', accountId: contaB.id, categoryId: catA.id }],
  ['transação no cartão da Ana', '/transactions', { tipo: 'despesa', descricao: 'x', valor: 1, data: '2026-12-20', accountId: contaB.id, cardId: cartaoA.id }],
  ['transferência para a conta da Ana', '/transactions', { tipo: 'transferência', descricao: 'x', valor: 1, data: '2026-12-20', accountId: contaB.id, contaDestinoId: contaA.id }],
  ['parcelamento na conta da Ana', '/installments', { descricao: 'x', valorTotal: 100, numeroParcelas: 2, dataCompra: '2026-12-01', primeiroVencimento: '2027-01-01', accountId: contaA.id }],
  ['parcelamento no cartão da Ana', '/installments', { descricao: 'x', valorTotal: 100, numeroParcelas: 2, dataCompra: '2026-12-01', cardId: cartaoA.id }],
  ['parcelamento com categoria da Ana', '/installments', { descricao: 'x', valorTotal: 100, numeroParcelas: 2, dataCompra: '2026-12-01', primeiroVencimento: '2027-01-01', accountId: contaB.id, categoryId: catA.id }],
  ['recorrência na conta da Ana', '/recurring-rules', { tipo: 'despesa', descricao: 'x', valorEstimado: 1, frequencia: 'mensal', dataInicio: '2027-01-01', accountId: contaA.id }],
  ['recorrência no cartão da Ana', '/recurring-rules', { tipo: 'despesa', descricao: 'x', valorEstimado: 1, frequencia: 'mensal', dataInicio: '2027-01-01', cardId: cartaoA.id }],
  ['recorrência com categoria da Ana', '/recurring-rules', { tipo: 'despesa', descricao: 'x', valorEstimado: 1, frequencia: 'mensal', dataInicio: '2027-01-01', accountId: contaB.id, categoryId: catA.id }],
  ['orçamento na categoria da Ana', '/budgets', { categoryId: catA.id, limiteMensal: 1, mes: 12, ano: 2026 }],
  ['aplicar sugestão na categoria da Ana', '/budgets/aplicar-sugestoes', { mes: 1, ano: 2027, itens: [{ categoryId: catA.id, limiteMensal: 1 }] }],
  ['meta com categoria da Ana', '/goals', { nome: 'x', valorAlvo: 1, dataInicio: '2026-12-01', dataFim: '2027-12-01', categoryId: catA.id }],
  ['cartão na conta da Ana', '/cards', { accountId: contaA.id, nome: 'x', tipo: 'crédito', vencimentoFatura: 10, dataFechamentoFatura: 3 }],
  ['subcategoria da categoria da Ana', '/categories', { nome: 'x sub', tipo: 'despesa', categoriaPaiId: catA.id }],
  ['investimento na corretora da Ana', '/investments/transactions', { accountId: corretoraA.id, tipo: 'compra', ticker: 'BETO3', tipoAtivo: 'acao', quantidade: 1, precoUnitario: 1, data: '2026-12-01' }],
  ['investimento no ativo criado pela Ana', '/investments/transactions', { accountId: corretoraB.id, tipo: 'compra', assetId: movA.assetId, quantidade: 1, precoUnitario: 1, data: '2026-12-01' }],
];
for (const [nome, p, body] of refs) {
  const r = await b('POST', p, body);
  check(`${nome} → ${r.status}`, recusou(r) && vazou(r).length === 0, [r.status, vazou(r), r.txt.slice(0, 120)]);
}
// Mesmo ticker que a Ana criou: o Beto ganha um ativo próprio, não o dela.
{
  const r = await b('POST', '/investments/transactions', { accountId: corretoraB.id, tipo: 'compra', ticker: 'ANA3', tipoAtivo: 'acao', quantidade: 1, precoUnitario: 1, data: '2026-12-01' });
  check(`ticker ANA3 pelo Beto vira ativo dele (${r.status})`, r.status === 201 && r.body.assetId !== movA.assetId, [r.status, r.body?.assetId]);
  check('e não traz o nome que a Ana deu ao ativo', !r.txt.includes('Ativo da Ana'));
}
// Edições do Beto apontando para coisas da Ana
{
  const txB = (await b('POST', '/transactions', { tipo: 'despesa', descricao: 'do Beto', valor: 1, data: '2026-12-20', accountId: contaB.id })).body;
  const recB = (await b('POST', '/recurring-rules', { tipo: 'despesa', descricao: 'do Beto', valorEstimado: 1, frequencia: 'mensal', dataInicio: '2027-01-01', accountId: contaB.id })).body;
  const parcB = (await b('POST', '/installments', { descricao: 'do Beto', valorTotal: 100, numeroParcelas: 2, dataCompra: '2026-12-01', primeiroVencimento: '2027-01-01', accountId: contaB.id })).body;
  const metaB = (await b('POST', '/goals', { nome: 'do Beto', valorAlvo: 1, dataInicio: '2026-12-01', dataFim: '2027-12-01' })).body;
  const edicoes = [
    ['mover transação para a conta da Ana', `/transactions/${txB.id}`, { accountId: contaA.id }],
    ['pôr categoria da Ana na transação', `/transactions/${txB.id}`, { categoryId: catA.id }],
    ['virar transferência para a conta da Ana', `/transactions/${txB.id}`, { tipo: 'transferência', contaDestinoId: contaA.id }],
    ['pôr categoria da Ana na recorrência', `/recurring-rules/${recB.id}`, { categoryId: catA.id }],
    ['pôr categoria da Ana no parcelamento', `/installments/${parcB.id}`, { categoryId: catA.id }],
    ['pôr categoria da Ana na meta', `/goals/${metaB.id}`, { categoryId: catA.id }],
  ];
  for (const [nome, p, body] of edicoes) {
    const r = await b('PATCH', p, body);
    check(`${nome} → ${r.status}`, recusou(r) && vazou(r).length === 0, [r.status, vazou(r), r.txt.slice(0, 120)]);
  }
  const fatB = await b('GET', '/card-invoices');
  check('Beto não tem fatura (nenhuma compra entrou no cartão da Ana)', (Array.isArray(fatB.body) ? fatB.body : fatB.body.data).length === 0);
}

// ─── 5. Zerar dados do Beto não toca na Ana ──────────────────────────────────
log('\n── Zerar dados');
{
  const r = await b('POST', '/users/profile/zerar-dados', { confirmacao: 'ZERAR' });
  check(`Beto zera os próprios dados (${r.status})`, r.status < 300, r.txt.slice(0, 120));
}

// ─── 6. Os dados de A continuam exatamente iguais ────────────────────────────
log('\n── Dados da Ana depois de tudo');
const fotoDepois = JSON.stringify(await Promise.all([
  a('GET', `/accounts/${contaA.id}`), a('GET', `/transactions/${txA.id}`), a('GET', `/recurring-rules/${recA.id}`),
  a('GET', `/installments/${parcA.id}`), a('GET', `/budgets/${orcA.id}`), a('GET', `/goals/${metaA.id}`),
  a('GET', '/investments/positions'), a('GET', `/card-invoices/${faturaA.id}`), a('GET', `/categories/${catA.id}`),
].map(async (p) => (await p).body)).then((xs) => xs.map((x) => (x && typeof x === 'object' ? { ...x, proximaOcorrencia: undefined, valorPrevisto: undefined } : x))));
const normaliza = (s) => JSON.stringify(JSON.parse(s).map((x) => (x && typeof x === 'object' ? { ...x, proximaOcorrencia: undefined, valorPrevisto: undefined } : x)));
check('tudo da Ana idêntico ao de antes dos ataques', normaliza(fotoAntes) === fotoDepois);
const listaA = (await a('GET', '/transactions?limit=100')).body;
check('a Ana não vê nada do Beto', !listaA.data.some((t) => t.descricao?.includes('Beto') || t.descricao === 'x'), listaA.data.map((t) => t.descricao));
const catsA = (await a('GET', '/categories')).body;
check('a Ana não vê categoria do Beto', !(Array.isArray(catsA) ? catsA : catsA.data).some((c) => c.nome === 'x sub'));

log(`\n${oks} ok, ${falhas} falhas`);
process.exit(falhas > 0 ? 1 : 0);
