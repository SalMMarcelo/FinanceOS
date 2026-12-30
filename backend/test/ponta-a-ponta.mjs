// Teste ponta a ponta: exercita a API real contra um banco descartável.
// Rode por scripts/teste-ponta-a-ponta.sh, que sobe tudo e fixa o relógio da
// API em 30/12/2026 — as datas esperadas abaixo partem desse "hoje".
const BASE = process.env.API_URL ?? 'http://localhost:3999/api/v1';
let token;
let falhas = 0, oks = 0;
const log = (...a) => console.log(...a);

async function api(method, path, body, esperado) {
  const res = await fetch(BASE + path, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const txt = await res.text();
  let json; try { json = txt ? JSON.parse(txt) : null; } catch { json = txt; }
  if (esperado !== undefined && res.status !== esperado) {
    falhas++; log(`  ✗ ${method} ${path} → ${res.status} (esperado ${esperado}):`, JSON.stringify(json).slice(0, 300));
  } else if (esperado === undefined && res.status >= 400) {
    log(`  ! ${method} ${path} → ${res.status}:`, JSON.stringify(json).slice(0, 300));
  }
  return { status: res.status, body: json };
}
function check(nome, cond, detalhe) {
  if (cond) { oks++; log(`  ✓ ${nome}`); }
  else { falhas++; log(`  ✗ ${nome}`, detalhe !== undefined ? '→ ' + JSON.stringify(detalhe) : ''); }
}
const eq = (a, b) => Math.abs(Number(a) - Number(b)) < 0.005;
const saldo = async (id) => Number((await api('GET', `/accounts/${id}`)).body.saldoAtual);
const transacoes = async (q) => (await api('GET', `/transactions?limit=100&${q}`)).body.data;

const email = `teste${Date.now()}@ex.com`;
await api('POST', '/auth/register', { email, password: 'senha12345', nome: 'Teste' }, 201);
const login = await api('POST', '/auth/login', { email, password: 'senha12345' });
token = login.body.accessToken ?? login.body.access_token ?? login.body.tokens?.accessToken;
if (!token) { log('sem token', login.body); process.exit(1); }

const conta = (await api('POST', '/accounts', { nome: 'Corrente', tipo: 'corrente', saldoInicial: 5000 }, 201)).body;
const corretora = (await api('POST', '/accounts', { nome: 'Corretora', tipo: 'investimento', saldoInicial: 10000 }, 201)).body;
const cartao = (await api('POST', '/cards', { accountId: conta.id, nome: 'Nubank', tipo: 'crédito', vencimentoFatura: 10, dataFechamentoFatura: 3, limite: 5000 }, 201)).body;
const cats = (await api('GET', '/categories')).body;
const listaCats = Array.isArray(cats) ? cats : cats.data;
const catDespesa = listaCats.find((c) => c.tipo === 'despesa') ?? listaCats[0];
log(`conta ${conta.id.slice(0, 8)}, saldo ${conta.saldoAtual}`);

// ═══════════════════════════════ RECORRÊNCIAS ═══════════════════════════════
log('\n── Recorrências');
{
  const r = await api('POST', '/recurring-rules', {
    tipo: 'despesa', descricao: 'Aluguel', valorEstimado: 1500, frequencia: 'mensal', diaDoMes: 5,
    dataInicio: '2026-10-01', accountId: conta.id, categoryId: catDespesa?.id,
  }, 201);
  const regra = r.body;
  let occ = (await transacoes('')).filter((t) => t.recurringRuleId === regra.id);
  const datas = occ.map((t) => String(t.dataCompetencia).slice(0, 10)).sort();
  log('    ocorrências do aluguel:', datas.length, datas[0], '…', datas.at(-1));
  check('aluguel: 13 ocorrências (dez em atraso + 12 meses)', occ.length === 13, occ.length);
  check('aluguel: nenhuma confirmada, saldo intacto', occ.every((t) => !t.confirmada) && eq(await saldo(conta.id), 5000));
  check('aluguel: proximaOcorrencia = 2027-01-05', regra.proximaOcorrencia === '2027-01-05', regra.proximaOcorrencia);
  check('aluguel: ocorrência de dezembro (05/12, já passou, início em outubro) existe?', datas.includes('2026-12-05'), datas[0]);

  // Confirmar com valor diferente
  occ.sort((a, b) => String(a.dataCompetencia).localeCompare(String(b.dataCompetencia)));
  const jan = occ.find((t) => String(t.dataCompetencia).startsWith('2027-01'));
  await api('POST', `/transactions/${jan.id}/confirmar`, { valor: 1550 }, 201);
  check('confirmar ocorrência com valor real tira 1550 do saldo', eq(await saldo(conta.id), 3450), await saldo(conta.id));

  // Mudar dia do mês depois de pagar janeiro adiantado: janeiro não pode duplicar
  await api('PATCH', `/recurring-rules/${regra.id}`, { diaDoMes: 10 }, 200);
  occ = (await transacoes('')).filter((t) => t.recurringRuleId === regra.id);
  const deJaneiro = occ.filter((t) => String(t.dataCompetencia).startsWith('2027-01'));
  check('mudar diaDoMes após pagar jan adiantado não duplica janeiro', deJaneiro.length === 1,
    deJaneiro.map((t) => [t.dataCompetencia, t.confirmada]));

  // Mudar valor: futuras previstas seguem, confirmada não
  await api('PATCH', `/recurring-rules/${regra.id}`, { valorEstimado: 1600 }, 200);
  occ = (await transacoes('')).filter((t) => t.recurringRuleId === regra.id);
  check('mudar valor atualiza previstas futuras', occ.filter((t) => !t.confirmada).every((t) => eq(t.valor, 1600)),
    occ.map((t) => t.valor));
  check('mudar valor não mexe na confirmada', occ.filter((t) => t.confirmada).every((t) => eq(t.valor, 1550)));

  // Excluir uma ocorrência = pular; não volta ao regenerar
  const fev = occ.find((t) => String(t.dataCompetencia).startsWith('2027-02'));
  await api('DELETE', `/transactions/${fev.id}`, null, 204);
  await api('PATCH', `/recurring-rules/${regra.id}`, { descricao: 'Aluguel apto' }, 200);
  occ = (await transacoes('')).filter((t) => t.recurringRuleId === regra.id);
  check('ocorrência excluída não é recriada', !occ.some((t) => String(t.dataCompetencia).startsWith('2027-02')),
    occ.map((t) => t.dataCompetencia));
  check('renomear regra renomeia as previstas', occ.filter((t) => !t.confirmada).every((t) => t.descricao === 'Aluguel apto'),
    [...new Set(occ.map((t) => t.descricao))]);

  // Pausar
  const pausada = (await api('PATCH', `/recurring-rules/${regra.id}`, { ativa: false }, 200)).body;
  occ = (await transacoes('')).filter((t) => t.recurringRuleId === regra.id);
  check('pausar remove previstas (inclusive a de dez em atraso), mantém confirmada', occ.length === 1 && occ[0].confirmada, occ.map((t) => [t.dataCompetencia, t.confirmada]));
  check('pausada: proximaOcorrencia null', pausada.proximaOcorrencia === null);
  await api('PATCH', `/recurring-rules/${regra.id}`, { ativa: true }, 200);
  occ = (await transacoes('')).filter((t) => t.recurringRuleId === regra.id);
  check('reativar regenera (sem fev pulado, sem duplicar jan)', occ.length === 12, occ.map((t) => t.dataCompetencia).sort());

  // Dia 31 em fevereiro
  const sal = (await api('POST', '/recurring-rules', {
    tipo: 'receita', descricao: 'Salário', valorEstimado: 8000, frequencia: 'mensal', diaDoMes: 31,
    dataInicio: '2026-12-01', accountId: conta.id,
  }, 201)).body;
  const occSal = (await transacoes('')).filter((t) => t.recurringRuleId === sal.id).map((t) => String(t.dataCompetencia).slice(0, 10)).sort();
  check('salário dia 31: fevereiro cai em 28/02', occSal.includes('2027-02-28'), occSal.slice(0, 4));
  check('salário dia 31: 31/12/2026 (amanhã) gerado', occSal.includes('2026-12-31'), occSal[0]);

  // Valor variável: média das 3 últimas confirmadas
  const luz = (await api('POST', '/recurring-rules', {
    tipo: 'despesa', descricao: 'Luz', valorEstimado: 200, valorVariavel: true, frequencia: 'mensal', diaDoMes: 15,
    dataInicio: '2027-01-01', accountId: conta.id,
  }, 201)).body;
  let occLuz = (await transacoes('')).filter((t) => t.recurringRuleId === luz.id)
    .sort((a, b) => String(a.dataCompetencia).localeCompare(String(b.dataCompetencia)));
  await api('POST', `/transactions/${occLuz[0].id}/confirmar`, { valor: 260 }, 201);
  const luzDepois = (await api('GET', `/recurring-rules/${luz.id}`)).body;
  check('valor variável: valorPrevisto = 260 após 1 confirmação', eq(luzDepois.valorPrevisto, 260), luzDepois.valorPrevisto);
  occLuz = (await transacoes('')).filter((t) => t.recurringRuleId === luz.id && !t.confirmada);
  check('valor variável: previstas restantes passam a 260 (sem esperar 6h)', occLuz.every((t) => eq(t.valor, 260)),
    [...new Set(occLuz.map((t) => t.valor))]);

  // Semanal e anual
  const sem = (await api('POST', '/recurring-rules', {
    tipo: 'despesa', descricao: 'Feira', valorEstimado: 100, frequencia: 'semanal', diaDaSemana: 6,
    dataInicio: '2026-12-30', accountId: conta.id,
  }, 201)).body;
  const occSem = (await transacoes('')).filter((t) => t.recurringRuleId === sem.id).map((t) => String(t.dataCompetencia).slice(0, 10)).sort();
  check('semanal sábado: primeira 2027-01-02', occSem[0] === '2027-01-02', occSem[0]);
  check('semanal: ~52 ocorrências', occSem.length >= 52 && occSem.length <= 53, occSem.length);
  const anual = (await api('POST', '/recurring-rules', {
    tipo: 'despesa', descricao: 'IPVA', valorEstimado: 2000, frequencia: 'anual', diaDoMes: 20, mesDoAno: 3,
    dataInicio: '2026-01-01', accountId: conta.id,
  }, 201)).body;
  const occAnual = (await transacoes('')).filter((t) => t.recurringRuleId === anual.id).map((t) => String(t.dataCompetencia).slice(0, 10));
  check('anual: só 2027-03-20', occAnual.length === 1 && occAnual[0] === '2027-03-20', occAnual);

  // No cartão
  const net = (await api('POST', '/recurring-rules', {
    tipo: 'despesa', descricao: 'Streaming', valorEstimado: 55.9, frequencia: 'mensal', diaDoMes: 15,
    dataInicio: '2027-01-01', cardId: cartao.id,
  }, 201)).body;
  const occNet = (await transacoes('')).filter((t) => t.recurringRuleId === net.id);
  check('recorrência no cartão: 12 ocorrências com fatura', occNet.length === 12 && occNet.every((t) => t.cardInvoiceId), occNet.length);
  const fatFev = (await api('GET', `/card-invoices/${occNet.find((t) => String(t.dataCompetencia) === '2027-01-15').cardInvoiceId}`)).body;
  check('streaming de 15/01 na fatura que fecha 03/02 e vence 10/02', fatFev.dataVencimento === '2027-02-10' && eq(fatFev.valorTotal, 55.9),
    [fatFev.dataFechamento, fatFev.dataVencimento, fatFev.valorTotal]);

  // Excluir regra
  await api('DELETE', `/recurring-rules/${regra.id}`, null, 204);
  occ = (await transacoes('')).filter((t) => t.descricao?.startsWith('Aluguel'));
  check('excluir regra: só a confirmada fica', occ.filter((t) => t.confirmada).length === 1 && occ.every((t) => t.confirmada || String(t.dataCompetencia) < '2026-12-30'), occ.map((t) => [t.dataCompetencia, t.confirmada]));
}

// ═══════════════════════════════ PARCELAMENTOS ═══════════════════════════════
log('\n── Parcelamentos');
{
  const s0 = await saldo(conta.id);
  const p = (await api('POST', '/installments', {
    descricao: 'Geladeira', valorTotal: 1200, numeroParcelas: 12, dataCompra: '2026-10-15',
    primeiroVencimento: '2026-11-10', accountId: conta.id, categoryId: catDespesa?.id,
  }, 201)).body;
  check('compra em andamento: 2 parcelas pagas (nov, dez)', p.parcelasPagas === 2 && p.parcelasRestantes === 10, [p.parcelasPagas, p.parcelasRestantes]);
  check('saldo caiu só 200', eq(await saldo(conta.id), s0 - 200), [s0, await saldo(conta.id)]);
  check('proximoVencimento = 2027-01-10', p.proximoVencimento === '2027-01-10', p.proximoVencimento);
  check('saldoDevedor = 1000', eq(p.saldoDevedor, 1000), p.saldoDevedor);

  const tres = (await api('POST', '/installments', {
    descricao: 'Fone', valorTotal: 100, numeroParcelas: 3, dataCompra: '2026-12-30',
    primeiroVencimento: '2027-01-30', accountId: conta.id,
  }, 201)).body;
  const det = (await api('GET', `/installments/${tres.id}`)).body;
  check('100 em 3x = 33,34 + 33,33 + 33,33', det.parcelas.map((x) => Number(x.valor)).join() === '33.34,33.33,33.33', det.parcelas.map((x) => x.valor));
  check('vencimento de 30/01 em fevereiro cai 28/02', String(det.parcelas[1].data).slice(0, 10) === '2027-02-28', det.parcelas.map((x) => x.data));
  check('vencimento de março volta a 30/03 (não fica preso em 28)', String(det.parcelas[2].data).slice(0, 10) === '2027-03-30', det.parcelas[2].data);

  for (const parc of det.parcelas) await api('POST', `/transactions/${parc.id}/confirmar`, {}, 201);
  const quit = (await api('GET', `/installments/${tres.id}`)).body;
  check('confirmar todas → quitada', quit.status === 'quitada', quit.status);
  await api('POST', `/transactions/${det.parcelas[2].id}/desconfirmar`, null, 201);
  check('desconfirmar uma → volta a ativa', (await api('GET', `/installments/${tres.id}`)).body.status === 'ativa');

  await api('DELETE', `/transactions/${det.parcelas[0].id}`, null, 409);
  await api('PATCH', `/transactions/${det.parcelas[0].id}`, { valor: 10 }, 400);

  const s1 = await saldo(conta.id);
  await api('DELETE', `/installments/${p.id}`, null, 204);
  const canc = (await api('GET', `/installments/${p.id}`)).body;
  check('cancelar: status cancelada, 2 pagas ficam, previstas somem', canc.status === 'cancelada' && canc.parcelas.length === 2, [canc.status, canc.parcelas.length]);
  check('cancelar não mexe no saldo', eq(await saldo(conta.id), s1));

  // No cartão (fecha dia 3, vence dia 10). Compra em 30/12 → fatura de jan (fecha 03/01, vence 10/01)
  const pc = (await api('POST', '/installments', {
    descricao: 'Notebook', valorTotal: 3000, numeroParcelas: 3, dataCompra: '2026-12-30', cardId: cartao.id,
  }, 201)).body;
  const pcd = (await api('GET', `/installments/${pc.id}`)).body;
  check('parcelado no cartão: vencimentos 10/01, 10/02, 10/03', pcd.parcelas.map((x) => String(x.data).slice(0, 10)).join() === '2027-01-10,2027-02-10,2027-03-10',
    pcd.parcelas.map((x) => x.data));
  const faturas = (await api('GET', `/card-invoices?cardId=${cartao.id}`)).body;
  const listaFat = Array.isArray(faturas) ? faturas : faturas.data;
  const fatJan = listaFat.find((f) => f.mes === 1 && f.ano === 2027);
  check('fatura de jan = 1000', fatJan && eq(fatJan.valorTotal, 1000), fatJan?.valorTotal);
  const fatFev = listaFat.find((f) => f.mes === 2 && f.ano === 2027);
  check('fatura de fev = 1000 + streaming 55,90', fatFev && eq(fatFev.valorTotal, 1055.9), fatFev?.valorTotal);

  const s2 = await saldo(conta.id);
  await api('POST', `/card-invoices/${fatJan.id}/pagar`, { accountId: conta.id }, 201);
  check('pagar fatura de jan tira 1000 do saldo', eq(await saldo(conta.id), s2 - 1000), [s2, await saldo(conta.id)]);
  const pcd2 = (await api('GET', `/installments/${pc.id}`)).body;
  check('pagar fatura confirma a parcela 1', pcd2.parcelasPagas === 1, pcd2.parcelasPagas);

  await api('DELETE', `/installments/${pc.id}`, null, 204);
  const fat2 = (await api('GET', `/card-invoices/${fatFev.id}`)).body;
  check('cancelar parcelado no cartão tira da fatura de fev (só streaming)', eq(fat2.valorTotal, 55.9), fat2.valorTotal);
  check('fatura de jan paga continua 1000', eq((await api('GET', `/card-invoices/${fatJan.id}`)).body.valorTotal, 1000));
  await api('POST', `/card-invoices/${fatJan.id}/desfazer-pagamento`, null, 201);
  check('desfazer pagamento devolve os 1000', eq(await saldo(conta.id), s2), await saldo(conta.id));
}

// ═══════════════════════════════ INVESTIMENTOS ═══════════════════════════════
log('\n── Investimentos');
{
  await api('POST', '/investments/transactions', { accountId: conta.id, tipo: 'compra', ticker: 'PETR4', tipoAtivo: 'acao', quantidade: 10, precoUnitario: 30, data: '2026-12-01' }, 400);
  const c1 = (await api('POST', '/investments/transactions', {
    accountId: corretora.id, tipo: 'compra', ticker: 'petr4', tipoAtivo: 'acao', fonteCotacao: 'manual',
    quantidade: 100, precoUnitario: 30, taxas: 5, data: '2026-11-01',
  }, 201)).body;
  check('ticker vira maiúsculo', c1.asset?.ticker === 'PETR4', c1.asset?.ticker);
  check('compra tira 3005 do caixa', eq(await saldo(corretora.id), 6995), await saldo(corretora.id));
  await api('POST', '/investments/transactions', { accountId: corretora.id, tipo: 'compra', assetId: c1.assetId, quantidade: 50, precoUnitario: 36, data: '2026-11-20' }, 201);
  let cart = (await api('GET', '/investments/positions')).body;
  let pos = cart.data.find((x) => x.asset.ticker === 'PETR4');
  check('preço médio (3005+1800)/150 = 32,0333', Math.abs(pos.precoMedio - 32.033333) < 0.0001, pos.precoMedio);

  const venda = (await api('POST', '/investments/transactions', { accountId: corretora.id, tipo: 'venda', assetId: c1.assetId, quantidade: 60, precoUnitario: 40, taxas: 3, data: '2026-12-10' }, 201)).body;
  cart = (await api('GET', '/investments/positions')).body;
  pos = cart.data.find((x) => x.asset.ticker === 'PETR4');
  check('venda não muda preço médio', Math.abs(pos.precoMedio - 32.033333) < 0.0001, pos.precoMedio);
  check('quantidade 90', eq(pos.quantidade, 90), pos.quantidade);
  check('lucro realizado = 60*(40-32,0333) - 3 = 475', eq(pos.lucroRealizado, 475), pos.lucroRealizado);
  check('caixa = 6995 - 1800 + 2397 = 7592', eq(await saldo(corretora.id), 7592), await saldo(corretora.id));

  await api('POST', '/investments/transactions', { accountId: corretora.id, tipo: 'venda', assetId: c1.assetId, quantidade: 91, precoUnitario: 40, data: '2026-12-20' }, 409);
  await api('POST', '/investments/transactions', { accountId: corretora.id, tipo: 'venda', assetId: c1.assetId, quantidade: 10, precoUnitario: 40, data: '2026-10-01' }, 409);
  await api('DELETE', `/investments/transactions/${c1.id}`, null, 409);

  await api('POST', '/investments/transactions', { accountId: corretora.id, tipo: 'dividendo', assetId: c1.assetId, precoUnitario: 45.5, data: '2026-12-15' }, 201);
  cart = (await api('GET', '/investments/positions')).body;
  pos = cart.data.find((x) => x.asset.ticker === 'PETR4');
  check('dividendo soma em proventos e no caixa', eq(pos.proventos, 45.5) && eq(await saldo(corretora.id), 7637.5), [pos.proventos, await saldo(corretora.id)]);
  check('sem cotação: valor de mercado = custo, sinalizado', pos.semCotacao && eq(pos.valorMercado, pos.custoTotal));

  await api('POST', `/assets/${c1.assetId}/cotacoes`, { preco: 38 }, 201);
  cart = (await api('GET', '/investments/positions')).body;
  pos = cart.data.find((x) => x.asset.ticker === 'PETR4');
  check('com cotação 38: valor de mercado 3420', eq(pos.valorMercado, 3420), pos.valorMercado);

  const btc = (await api('POST', '/investments/transactions', {
    accountId: corretora.id, tipo: 'compra', ticker: 'BTC', tipoAtivo: 'cripto', fonteCotacao: 'manual',
    quantidade: 0.00123456, precoUnitario: 512345.67, data: '2026-12-20',
  }, 201)).body;
  cart = (await api('GET', '/investments/positions')).body;
  const pbtc = cart.data.find((x) => x.asset.ticker === 'BTC');
  check('cripto fracionado guarda 8 casas', pbtc && eq(pbtc.quantidade, 0.00123456) && String(btc.quantidade).includes('0.00123456'), [btc.quantidade, pbtc?.quantidade]);
  check('caixa após BTC = 7637,5 - 632,52', eq(await saldo(corretora.id), 7637.5 - 632.52), await saldo(corretora.id));

  const sum = (await api('GET', '/dashboard/summary')).body;
  check('dashboard: patrimonioInvestido = soma da carteira', eq(sum.patrimonioInvestido, cart.totais.valorMercado), [sum.patrimonioInvestido, cart.totais.valorMercado]);

  await api('DELETE', `/investments/transactions/${venda.id}`, null, 204);
  check('excluir venda devolve o caixa', eq(await saldo(corretora.id), 7637.5 - 632.52 - 2397), await saldo(corretora.id));

  // Isolamento: outro usuário não vê ativo nem posição
  const t0 = token;
  const e2 = `outro${Date.now()}@ex.com`;
  await api('POST', '/auth/register', { email: e2, password: 'senha12345', nome: 'Outro' }, 201);
  const l2 = await api('POST', '/auth/login', { email: e2, password: 'senha12345' });
  token = l2.body.accessToken ?? l2.body.access_token ?? l2.body.tokens?.accessToken;
  const ativosOutro = (await api('GET', '/assets?q=PETR')).body;
  check('outro usuário não vê o ativo criado por mim', Array.isArray(ativosOutro) && ativosOutro.length === 0, ativosOutro);
  await api('POST', `/assets/${c1.assetId}/cotacoes`, { preco: 1 }, 404);
  token = t0;
}

// ═══════════════════════════════ DASHBOARD / ORÇAMENTO ═══════════════════════
log('\n── Dashboard e orçamento com previstas');
{
  const proj = (await api('GET', '/dashboard/projection')).body;
  log('    projeção:', JSON.stringify(proj));
  check('projeção conta o salário previsto de 31/12', proj.previstoEntradas >= 8000, proj.previstoEntradas);
  const b = await api('GET', '/budgets/sugestoes?mes=1&ano=2027');
  log('    sugestões:', b.status, JSON.stringify(b.body).slice(0, 200));
}

log('\n── Chamadas das telas novas');
{
  const ate = (await api('GET', '/transactions?limit=100&dataFim=2026-12-31', null, 200)).body;
  check('lista padrão (até fim do mês) não traz 2027', ate.data.every((t) => String(t.data) <= '2026-12-31'), ate.data.map((t) => t.data).slice(0, 5));
  const todas = (await api('GET', '/transactions?limit=1')).body.total;
  log(`    total geral ${todas}, até o fim do mês ${ate.total}`);
  const ag = (await api('GET', '/transactions?limit=100&confirmada=false&ordem=asc', null, 200)).body.data;
  const ds = ag.map((t) => String(t.data));
  check('agendadas em ordem crescente', ds.every((d, i) => i === 0 || ds[i - 1] <= d), ds.slice(0, 5));
  await api('GET', '/transactions?ordem=xyz', null, 400);
  const regras = (await api('GET', '/recurring-rules')).body.data;
  const luz = regras.find((r) => r.descricao === 'Luz');
  check('GET recurring-rules traz categoryId', 'categoryId' in luz, Object.keys(luz));
  const ed = (await api('PATCH', `/recurring-rules/${luz.id}`, {
    descricao: 'Luz casa', valorEstimado: 210, valorVariavel: true, diaDoMes: 20, dataFim: null, categoryId: null,
  }, 200)).body;
  check('PATCH como a tela manda (dataFim null, categoryId null)', ed.descricao === 'Luz casa' && ed.diaDoMes === 20, ed);
  const occ = (await transacoes('')).filter((t) => t.recurringRuleId === luz.id);
  const jan = occ.filter((t) => String(t.dataCompetencia).startsWith('2027-01'));
  check('mudar luz de 15 para 20 com jan confirmada: jan continua única', jan.length === 1 && jan[0].confirmada, jan.map((t) => t.dataCompetencia));
  check('previstas da luz no dia 20', occ.filter((t) => !t.confirmada).every((t) => String(t.dataCompetencia).endsWith('-20')));
  const sem = regras.find((r) => r.descricao === 'Feira');
  await api('PATCH', `/recurring-rules/${sem.id}`, { diaDaSemana: 1 }, 200);
  const occSem = (await transacoes('')).filter((t) => t.recurringRuleId === sem.id);
  check('semanal sábado→segunda: ~52 ocorrências, sem duplicar semana', occSem.length >= 52 && occSem.length <= 53, occSem.length);
}

log(`\n${oks} ok, ${falhas} falhas`);
process.exit(falhas > 0 ? 1 : 0);
