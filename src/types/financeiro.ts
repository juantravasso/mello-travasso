import type { Dre, Lancamento, PeriodoDoFluxo, Regime } from "@/lib/erp/financeiro";

export interface PainelFinanceiro {
  saldo: number;
  temConta: boolean;
  aReceber: number;
  aReceberVencido: number;
  aPagar: number;
  aPagarVencido: number;
  saldoEm30Dias: number;
  menorSaldo: { valor: number; data: string };
  meses: { mes: string; receita: number; lucro: number }[];
  maioresDespesas: { nome: string; valor: number }[];
}

export interface ResultadoDoPeriodo {
  regime: Regime;
  de: string;
  ate: string;
  dre: Dre;
  anterior: Dre;
  periodoAnterior: { de: string; ate: string };
  lancamentos: Lancamento[];
}

export interface FluxoDeCaixa {
  periodos: PeriodoDoFluxo[];
  saldoHoje: number;
  temConta: boolean;
  vencidos: { aReceber: number; aPagar: number };
}

export interface ProjetoRentavel {
  id: string;
  nome: string;
  cliente: string;
  concluido: boolean;
  receita: number;
  custo: number;
  margem: number;
  percentual: number | null;
  previsto?: number;
}
