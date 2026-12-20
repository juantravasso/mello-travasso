export interface RelatorioGerado {
  colunas: { titulo: string; direita?: boolean }[];
  linhas: { id: string; celulas: string[] }[];
  /** Totais, em uma frase. */
  resumo: string;
}

/** O que uma pessoa fez em orçamentos no período, para acompanhar comissão e meta. */
export interface DesempenhoUsuario {
  aprovados: number;
  valorAprovado: number;
  recusados: number;
  cancelados: number;
  emAberto: number;
  valorEmAberto: number;
  orcamentos: { id: string; numero: number; titulo: string; cliente: string; status: string; data: string; total: number }[];
}
