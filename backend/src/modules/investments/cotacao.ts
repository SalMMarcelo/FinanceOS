import { Asset } from './entities/asset.entity';

/**
 * Cotação automática de um ativo, em reais. `fonteCotacao = 'brapi'` quer
 * dizer "automática" (o nome ficou da primeira versão): a brapi só é usada
 * com BRAPI_TOKEN, porque sem token ela cota apenas 4 ativos de teste. Sem
 * token — o caso da produção —, a fonte é o Yahoo Finance, que cobre ações,
 * FIIs, ETFs e BDRs da B3 (TICKER.SA) e cripto (em dólar, convertida pelo
 * câmbio do dia). Renda fixa e Tesouro não têm cotação pública: são manuais.
 */

export interface Cotacao {
  preco: number;
  nome?: string;
}

type Fetch = typeof fetch;
const TEMPO_LIMITE = 10_000;
const NAVEGADOR = { 'User-Agent': 'Mozilla/5.0' };

export const temCotacaoAutomatica = (tipo: Asset['tipo']) => tipo !== 'renda_fixa' && tipo !== 'tesouro';

async function yahoo(simbolo: string, f: Fetch): Promise<Cotacao | null> {
  const res = await f(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(simbolo)}`, {
    headers: NAVEGADOR,
    signal: AbortSignal.timeout(TEMPO_LIMITE),
  });
  if (!res.ok) return null;
  const corpo = (await res.json()) as {
    chart?: { result?: Array<{ meta?: { regularMarketPrice?: number; longName?: string; shortName?: string } }> | null };
  };
  const meta = corpo.chart?.result?.[0]?.meta;
  if (typeof meta?.regularMarketPrice !== 'number') return null;
  return { preco: meta.regularMarketPrice, nome: meta.longName ?? meta.shortName };
}

async function brapi(ticker: string, token: string, f: Fetch): Promise<Cotacao | null> {
  const res = await f(`https://brapi.dev/api/quote/${encodeURIComponent(ticker)}?token=${encodeURIComponent(token)}`, {
    signal: AbortSignal.timeout(TEMPO_LIMITE),
  });
  if (!res.ok) return null;
  const corpo = (await res.json()) as { results?: Array<{ regularMarketPrice?: number; longName?: string }> };
  const r = corpo.results?.[0];
  return typeof r?.regularMarketPrice === 'number' ? { preco: r.regularMarketPrice, nome: r.longName } : null;
}

/**
 * Busca a cotação; `null` quando nenhuma fonte conhece o ativo. Falha de
 * rede também vira `null` — quem chama decide se isso é erro.
 */
export async function buscarCotacao(
  asset: Pick<Asset, 'ticker' | 'tipo'>,
  opcoes: { token?: string; fetch?: Fetch; dolar?: () => Promise<number | null> } = {},
): Promise<Cotacao | null> {
  const f = opcoes.fetch ?? fetch;
  if (!temCotacaoAutomatica(asset.tipo)) return null;
  const ticker = asset.ticker.toUpperCase();
  try {
    if (asset.tipo === 'cripto') {
      const [emDolar, dolar] = await Promise.all([
        yahoo(`${ticker}-USD`, f),
        opcoes.dolar ? opcoes.dolar() : cotacaoDoDolar(f),
      ]);
      if (!emDolar || !dolar) return null;
      return { preco: Math.round(emDolar.preco * dolar * 100) / 100, nome: emDolar.nome };
    }
    if (opcoes.token) {
      const r = await brapi(ticker, opcoes.token, f).catch(() => null);
      if (r) return r;
    }
    return await yahoo(`${ticker}.SA`, f);
  } catch {
    return null;
  }
}

export async function cotacaoDoDolar(f: Fetch = fetch): Promise<number | null> {
  return (await yahoo('BRL=X', f).catch(() => null))?.preco ?? null;
}
