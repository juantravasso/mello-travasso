import type { ContaFinanceira, Obra, ResumoFinanceiroObra } from "@/types";
import { valorDoDestino } from "./estoque/rateio";

/**
 * Resumo do projeto. `totalMateriaisDoDeposito` é o material transferido do Depósito (ao valor da última compra): é
 * gasto do projeto mesmo sem conta, e soma ao que já foi pago para medir o orçamento. Numa nota rateada entre
 * destinos, só a parte do projeto conta (`valorDoDestino`).
 */
export function calcularResumoFinanceiro(obra: Obra, contas: ContaFinanceira[], totalMateriaisDoDeposito = 0): ResumoFinanceiroObra {
  const parte = (c: ContaFinanceira) => valorDoDestino(c, obra.id);
  const contasPagar = contas.filter((c) => c.tipo === "pagar");
  const contasReceber = contas.filter((c) => c.tipo === "receber");

  const totalPago = contasPagar.filter((c) => c.status === "baixada").reduce((s, c) => s + parte(c), 0);
  const totalEmAberto = contasPagar.filter((c) => c.status === "em_aberto").reduce((s, c) => s + parte(c), 0);
  const totalRecebido = contasReceber.filter((c) => c.status === "baixada").reduce((s, c) => s + parte(c), 0);
  const totalAReceber = contasReceber.filter((c) => c.status === "em_aberto").reduce((s, c) => s + parte(c), 0);

  return {
    obraId: obra.id,
    totalPago,
    totalEmAberto,
    totalRecebido,
    totalAReceber,
    totalMateriaisDoDeposito,
    orcamentoPrevisto: obra.orcamentoPrevisto,
    saldoOrcamento: obra.orcamentoPrevisto !== undefined ? obra.orcamentoPrevisto - totalPago - totalMateriaisDoDeposito : undefined,
  };
}

export interface MargemProjeto {
  /** Custo já realizado: pago + material do estoque. */
  custoRealizado: number;
  /** Recebido − custo realizado. */
  margemRealizada: number;
  /** Receita prevista (recebido + a receber) − custo previsto (realizado + a pagar em aberto). */
  margemPrevista: number;
  /** Margem prevista sobre a receita prevista, em % (null sem receita). */
  margemPrevistaPercentual: number | null;
  /** Quanto do orçamento já foi gasto, em % (null sem orçamento). */
  orcamentoUsadoPercentual: number | null;
}

const centavos = (v: number) => Math.round(v * 100) / 100;

/** Margem do projeto a partir do resumo: o que entrou menos o que saiu (contas e material), realizado e previsto. */
export function margemDoProjeto(r: ResumoFinanceiroObra): MargemProjeto {
  const custoRealizado = r.totalPago + r.totalMateriaisDoDeposito;
  const receitaPrevista = r.totalRecebido + r.totalAReceber;
  const margemPrevista = receitaPrevista - (custoRealizado + r.totalEmAberto);
  return {
    custoRealizado: centavos(custoRealizado),
    margemRealizada: centavos(r.totalRecebido - custoRealizado),
    margemPrevista: centavos(margemPrevista),
    margemPrevistaPercentual: receitaPrevista > 0 ? Math.round((margemPrevista / receitaPrevista) * 1000) / 10 : null,
    orcamentoUsadoPercentual: r.orcamentoPrevisto ? Math.round((custoRealizado / r.orcamentoPrevisto) * 1000) / 10 : null,
  };
}
