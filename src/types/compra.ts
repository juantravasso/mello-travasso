export type StatusCompra = "rascunho" | "efetivada" | "cancelada";

export interface ParcelaCompra {
  valor: number;
  dataVencimento: string; // ISO date
}

export interface ItemCompra {
  /** Id do item já gravado; ausente em item novo na tela. */
  id?: string;
  descricao: string;
  codigoFornecedor?: string;
  ncm?: string;
  /** GTIN/EAN do item (só dígitos). */
  codigoBarras?: string;
  unidade?: string;
  /** Unidades do MEU estoque por unidade da nota (1 caixa = 12 → 12). Padrão 1. */
  fatorConversao?: number;
  quantidade: number;
  valorUnitario: number;
  desconto: number;
  valorTotal: number;
  /** Projeto ou Depósito para onde o item vai. */
  obraId: string;
  /** Partes separadas para outros destinos (quantidade na unidade da nota); a sobra vai para `obraId`. */
  destinos?: { obraId: string; quantidade: number }[];
  /** Produto do catálogo identificado para este item. */
  produtoId?: string;
}

export interface CompraResumo {
  id: string;
  numero: number;
  status: StatusCompra;
  origem: "foto" | "manual" | "xml";
  dataCompra: string;
  dataEmissao?: string;
  numeroNf?: string;
  fornecedorNome: string;
  valorTotal: number;
  quantidadeItens: number;
  itensSemProduto: number;
  parcelas: number;
  /** Quanto das parcelas ainda está em aberto / já foi pago (só compra efetivada). */
  vencimentosAbertos: number;
  vencimentosPagos: number;
}

export interface CompraDetalhe extends Omit<CompraResumo, "quantidadeItens" | "itensSemProduto" | "parcelas" | "vencimentosAbertos" | "vencimentosPagos"> {
  fornecedorId?: string;
  serie?: string;
  chaveAcesso?: string;
  obraId: string;
  categoria?: string;
  formaPagamento?: string;
  frete: number;
  seguro: number;
  outrasDespesas: number;
  descontoTotal: number;
  valorProdutos: number;
  parcelas: ParcelaCompra[];
  observacao?: string;
  comprovanteUrl: string;
  contaFinanceiraId?: string;
  motivoCancelamento?: string;
  itens: ItemCompra[];
}

export interface EntradaCompra {
  origem: "foto" | "manual" | "xml";
  fornecedorId?: string;
  fornecedorNome: string;
  numeroNf?: string;
  serie?: string;
  chaveAcesso?: string;
  dataEmissao?: string;
  dataCompra: string;
  obraId: string;
  categoria?: string;
  formaPagamento?: string;
  frete: number;
  seguro: number;
  outrasDespesas: number;
  parcelas?: ParcelaCompra[];
  observacao?: string;
  comprovanteUrl: string;
  itens: ItemCompra[];
}

export interface FiltrosCompra {
  busca?: string;
  de?: string;
  ate?: string;
  status?: StatusCompra;
}

export interface ListaCompras {
  compras: CompraResumo[];
  totais: { quantidade: number; valorCompras: number; valorAberto: number; valorPago: number };
}

/** Como um item da compra casou com o catálogo. */
export type MotivoSugestao = "codigo_barras" | "vinculo" | "nome" | "parecido";

export interface SugestaoProduto {
  produtoId: string;
  produtoNome: string;
  motivo: MotivoSugestao;
  /** Conversão já lembrada para este item deste fornecedor. */
  fatorConversao?: number;
}

export interface EntradaSugestao {
  fornecedorId?: string;
  fornecedorNome?: string;
  itens: { descricao: string; codigoFornecedor?: string; codigoBarras?: string }[];
}

export interface ResultadoEfetivacao {
  compraId: string;
  contasCriadas: number;
}
