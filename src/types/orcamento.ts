export type StatusOrcamento = "rascunho" | "enviado" | "aprovado" | "recusado" | "cancelado";
export type TipoLinhaOrcamento = "servico" | "material";

export interface LinhaOrcamento {
  tipo: TipoLinhaOrcamento;
  /** Só em material: o produto do estoque. */
  produtoId?: string;
  descricao: string;
  unidade?: string;
  quantidade: number;
  valorUnitario: number;
}

export interface EntradaOrcamento {
  clienteId: string;
  data: string;
  validadeAte: string;
  titulo: string;
  endereco?: string;
  itens: LinhaOrcamento[];
  desconto: number;
  condicoes?: string;
  prazo?: string;
  observacao?: string;
}

export interface ResumoOrcamento {
  id: string;
  numero: number;
  status: StatusOrcamento;
  clienteId: string;
  clienteNome: string;
  titulo: string;
  data: string;
  validadeAte: string;
  total: number;
  obraId?: string;
  versao: string;
}

export interface OrcamentoDetalhado extends ResumoOrcamento {
  endereco?: string;
  itens: LinhaOrcamento[];
  desconto: number;
  condicoes?: string;
  prazo?: string;
  observacao?: string;
  motivoRecusa?: string;
  clienteTelefone?: string;
  clienteDocumento: string;
  projetoNome?: string;
  criadoPorNome: string;
  respondidoPorNome?: string;
  respondidoEm?: string;
  empresa: { nome: string; documento: string; telefone?: string; email?: string; endereco?: string };
}

export interface OpcoesOrcamento {
  clientes: { id: string; nome: string; endereco?: string }[];
  servicos: { nome: string; unidade?: string; preco: number }[];
  produtos: { id: string; nome: string; unidade?: string; preco?: number }[];
  projetos: { id: string; nome: string }[];
}

export interface EntradaAprovacao {
  projeto: { nome: string } | { obraId: string };
  parcelas: { valor: number; dataVencimento: string }[];
}
