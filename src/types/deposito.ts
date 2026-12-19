// Depósito: o estoque central da empresa. Material comprado para o Depósito não é custo de projeto até ser transferido.

/** Última compra de um produto (entrada por item de nota fiscal). */
export interface UltimaCompra {
  valorUnitario: number;
  data: string; // ISO datetime
  fornecedor?: string;
}

/** Quanto do produto está em cada local (Depósito ou projeto). */
export interface SaldoNoLocal {
  obraId: string;
  quantidade: number;
}

export interface ProdutoNoDeposito {
  produtoId: string;
  nome: string;
  unidade?: string;
  categoria?: string;
  estoqueMinimo?: number;
  /** Quantidade no Depósito. */
  quantidade: number;
  /** Quanto resta em cada projeto (sem o Depósito), para ver para onde o material já foi. */
  nosProjetos: SaldoNoLocal[];
  ultimaCompra?: UltimaCompra;
  /** Valor unitário usado nas transferências: o da última compra ou, sem compra, o custo médio (0 se nenhum dos dois). */
  valorUnitario: number;
  /** Valor do que está no Depósito, ao valor unitário acima. */
  valorEmEstoque: number;
  /** De onde veio o valor unitário usado nas contas acima. */
  origemDoValor: "ultima_compra" | "custo_medio" | "sem_valor";
  abaixoDoMinimo: boolean;
}

export interface VisaoDeposito {
  depositoId: string;
  produtos: ProdutoNoDeposito[];
  valorTotalEmEstoque: number;
  /** Quantos produtos com saldo no Depósito. */
  totalProdutos: number;
  /** Itens com saldo mas sem nenhum valor conhecido: a transferência deles entra no projeto a R$ 0,00. */
  semValor: number;
}

export type SentidoTransferencia = "para_projeto" | "devolucao";

export interface NovaTransferenciaInput {
  produtoId: string;
  /** O projeto envolvido (nunca o Depósito): destino na ida, origem na devolução. */
  obraId: string;
  /** Padrão: "para_projeto" (Depósito → projeto). "devolucao" traz o material de volta ao Depósito. */
  sentido?: SentidoTransferencia;
  quantidade: number;
  observacao?: string;
  /** Depósito de onde sai (ou para onde volta); sem isto, o padrão. */
  depositoId?: string;
}

export interface TransferenciaDeposito {
  /** Identifica a transferência (liga a saída do Depósito e a entrada no projeto). */
  id: string;
  produtoId: string;
  produtoNome: string;
  unidade?: string;
  /** O projeto envolvido. */
  obraId: string;
  sentido: SentidoTransferencia;
  quantidade: number;
  valorUnitario: number;
  /** quantidade × valorUnitario: soma ao gasto do projeto na ida e abate na devolução. */
  custo: number;
  lancadoPor: string;
  observacao?: string;
  criadoEm: string;
}

export interface Deposito {
  id: string;
  nome: string;
  sigla?: string;
  padrao: boolean;
  ativo: boolean;
}

export interface DepositoInput {
  nome: string;
  sigla?: string;
  padrao: boolean;
  ativo: boolean;
}

export type TipoMovimentacao = "entrada" | "saida" | "transferencia" | "destinar" | "devolver";

export interface MovimentacaoInput {
  tipo: TipoMovimentacao;
  /** De onde sai ou onde entra; sem isto, o depósito padrão. */
  depositoId?: string;
  /** Só na transferência. */
  destinoId?: string;
  /** Só ao destinar ou devolver. */
  obraId?: string;
  observacao?: string;
  linhas: { produtoId: string; quantidade: number }[];
}

export interface LancamentoDeEstoque {
  id: string;
  produtoId: string;
  produtoNome: string;
  unidade?: string;
  local: string;
  ehDeposito: boolean;
  tipo: "entrada" | "saida" | "ajuste";
  origem: "manual" | "item_produto" | "estorno" | "transferencia" | "entre_depositos" | "balanco" | "devolucao_compra";
  quantidade: number;
  valorUnitario?: number;
  lancadoPor: string;
  observacao?: string;
  criadoEm: string;
}
