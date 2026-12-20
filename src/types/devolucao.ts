export type StatusDevolucao = "rascunho" | "efetivada" | "cancelada";
/** O que acontece com o dinheiro: sai das parcelas em aberto ou o fornecedor devolve (conta a receber). */
export type FinanceiroDevolucao = "abater" | "receber";

export interface ItemDevolucao {
  compraItemId: string;
  produtoId: string;
  descricao: string;
  unidade?: string;
  /** Na unidade do estoque. */
  quantidade: number;
  valorUnitario: number;
  valorTotal: number;
}

/** Item da compra com o que ainda pode voltar. */
export interface ItemDevolvivel {
  compraItemId: string;
  produtoId: string;
  descricao: string;
  unidade?: string;
  comprado: number;
  disponivel: number;
  valorUnitario: number;
}

export interface DevolucaoResumo {
  id: string;
  numero: number;
  status: StatusDevolucao;
  compraId: string;
  compraNumero: number;
  numeroNf?: string;
  fornecedorNome: string;
  motivo: string;
  total: number;
  criadoEm: string;
  /** NF-e de devolução registrada (emitida fora do Elo). */
  nfDevolucao?: { chave: string; numero: string; serie: string };
}

export interface DevolucaoDetalhe extends DevolucaoResumo {
  retorno?: string;
  depositoId: string;
  depositoNome: string;
  financeiro?: FinanceiroDevolucao;
  itens: ItemDevolucao[];
  devolviveis: ItemDevolvivel[];
  /** Quanto das parcelas desta compra ainda está em aberto. */
  emAberto: number;
  criadoPorNome: string;
  efetivadoPorNome?: string;
  efetivadoEm?: string;
  /** O que a efetivação fez no financeiro, em frases. */
  ajustes: string[];
}

export interface EntradaDevolucao {
  depositoId: string;
  motivo: string;
  retorno?: string;
  itens: { compraItemId: string; quantidade: number; valorUnitario: number }[];
}
