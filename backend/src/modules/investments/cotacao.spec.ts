import { buscarCotacao } from './cotacao';

const resposta = (corpo: unknown, ok = true) => ({ ok, json: async () => corpo }) as Response;
const yahoo = (preco: number, nome = 'Nome') => resposta({ chart: { result: [{ meta: { regularMarketPrice: preco, longName: nome } }] } });
const naoAchou = () => resposta({ chart: { result: null, error: { code: 'Not Found' } } }, false);

/** fetch falso que responde por trecho da URL e guarda as URLs pedidas. */
function fetchFalso(rotas: Record<string, () => Response>) {
  const urls: string[] = [];
  const f = (async (url: string) => {
    urls.push(url);
    const chave = Object.keys(rotas).find((k) => url.includes(k));
    if (!chave) throw new Error(`sem rota para ${url}`);
    return rotas[chave]();
  }) as unknown as typeof fetch;
  return { f, urls };
}

describe('buscarCotacao', () => {
  it('ação da B3 sem token: Yahoo com sufixo .SA, com o nome', async () => {
    const { f, urls } = fetchFalso({ 'BBAS3.SA': () => yahoo(14.86, 'Banco do Brasil S.A.') });
    expect(await buscarCotacao({ ticker: 'bbas3', tipo: 'acao' }, { fetch: f })).toEqual({ preco: 14.86, nome: 'Banco do Brasil S.A.' });
    expect(urls).toHaveLength(1);
  });

  it('cripto: preço em dólar × câmbio, em centavos', async () => {
    const { f } = fetchFalso({ 'BTC-USD': () => yahoo(49002.79, 'Bitcoin USD'), 'BRL%3DX': () => yahoo(5.6753) });
    expect(await buscarCotacao({ ticker: 'BTC', tipo: 'cripto' }, { fetch: f })).toEqual({ preco: 278105.53, nome: 'Bitcoin USD' });
  });

  it('renda fixa e Tesouro não têm cotação automática e nem chamam a rede', async () => {
    const { f, urls } = fetchFalso({});
    expect(await buscarCotacao({ ticker: 'CDB-INTER', tipo: 'renda_fixa' }, { fetch: f })).toBeNull();
    expect(await buscarCotacao({ ticker: 'IPCA2035', tipo: 'tesouro' }, { fetch: f })).toBeNull();
    expect(urls).toHaveLength(0);
  });

  it('com token usa a brapi primeiro', async () => {
    const { f, urls } = fetchFalso({ 'brapi.dev': () => resposta({ results: [{ regularMarketPrice: 41.78, longName: 'Petrobras' }] }) });
    expect(await buscarCotacao({ ticker: 'PETR4', tipo: 'acao' }, { fetch: f, token: 't' })).toEqual({ preco: 41.78, nome: 'Petrobras' });
    expect(urls[0]).toContain('brapi.dev');
  });

  it('com token, se a brapi falha, cai no Yahoo', async () => {
    const { f } = fetchFalso({ 'brapi.dev': () => resposta({ error: true }, false), 'PETR4.SA': () => yahoo(41.7) });
    expect((await buscarCotacao({ ticker: 'PETR4', tipo: 'acao' }, { fetch: f, token: 't' }))?.preco).toBe(41.7);
  });

  it('ticker que ninguém conhece e queda de rede viram null, sem lançar', async () => {
    expect(await buscarCotacao({ ticker: 'XPTO99', tipo: 'acao' }, { fetch: fetchFalso({ 'XPTO99.SA': naoAchou }).f })).toBeNull();
    const caiu = (async () => { throw new Error('ECONNRESET'); }) as unknown as typeof fetch;
    expect(await buscarCotacao({ ticker: 'PETR4', tipo: 'acao' }, { fetch: caiu })).toBeNull();
  });
});
