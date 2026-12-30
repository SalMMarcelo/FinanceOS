import { EntityManager } from 'typeorm';
import { RecurringRule } from './entities/recurring-rule.entity';
import { Transaction } from '../transactions/entities/transaction.entity';
import { recalcularFatura } from '../card-invoices/fatura';

const centavos = (v: number) => Math.round(v * 100) / 100;

/** Fixo: o estimado. Variável: média das 3 últimas confirmadas, ou o estimado. */
export async function valorPrevisto(
  manager: EntityManager,
  regra: Pick<RecurringRule, 'id' | 'valorEstimado' | 'valorVariavel'>,
): Promise<number> {
  if (!regra.valorVariavel) return Number(regra.valorEstimado);
  const ultimas = await manager.find(Transaction, {
    where: { recurringRuleId: regra.id, confirmada: true },
    order: { dataCompetencia: 'DESC' },
    take: 3,
    select: ['valor'],
  });
  if (ultimas.length === 0) return Number(regra.valorEstimado);
  return centavos(ultimas.reduce((acc, t) => acc + Number(t.valor), 0) / ultimas.length);
}

/**
 * Valor variável (luz, água): as previstas acompanham a média das últimas
 * confirmadas. Roda ao confirmar, desconfirmar, editar ou excluir uma
 * ocorrência — esperar a rodada de 6 em 6 horas deixava a previsão velha.
 */
export async function reprevisarValorVariavel(manager: EntityManager, recurringRuleId: string): Promise<void> {
  const regra = await manager.findOne(RecurringRule, { where: { id: recurringRuleId } });
  if (!regra?.valorVariavel) return;
  const valor = await valorPrevisto(manager, regra);
  const previstas = await manager.find(Transaction, {
    where: { recurringRuleId, confirmada: false },
    select: ['id', 'valor', 'cardInvoiceId'],
  });
  const faturas = new Set<string>();
  for (const t of previstas.filter((p) => Number(p.valor) !== valor)) {
    await manager.update(Transaction, t.id, { valor });
    if (t.cardInvoiceId) faturas.add(t.cardInvoiceId);
  }
  for (const f of faturas) await recalcularFatura(manager, f);
}
