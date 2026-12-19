export interface Produto {
  id: string;
  nome: string;
  sku?: string;
  categoria?: string;
  unidade?: string; // ex.: "un", "kg", "m3", "saco"
  custoMedio?: number;
  estoqueMinimo?: number;
  observacao?: string;
  codigoBarras?: string;
  codigosBarrasExtras: string[];
  referencia?: string;
  tipo?: string;
  marca?: string;
  setor?: string;
  ativo: boolean;
  /** Em reais. */
  precoVenda?: number;
  /** Em %, sobre o último custo. */
  margem?: number;
  ncm?: string;
  cest?: string;
  origem?: number;
  cfop?: string;
  cstIcms?: string;
  /** Alíquotas em %. */
  icms?: number;
  cstPis?: string;
  pis?: number;
  cstCofins?: string;
  cofins?: number;
  cstIpi?: string;
  ipi?: number;
  criadoEm: string;
  atualizadoEm: string;
}

export type NovoProdutoInput = Omit<Produto, "id" | "custoMedio" | "criadoEm" | "atualizadoEm" | "ativo" | "codigosBarrasExtras"> & {
  ativo?: boolean;
  codigosBarrasExtras?: string[];
};

/** Linha da tela de Produtos. */
export interface ProdutoDoCatalogo extends ProdutoComSaldo {
  /** Preço unitário da última compra (ou custo médio, sem compra). */
  ultimoCusto?: number;
  ultimaCompra?: string;
}

export interface SaldoPorObra {
  obraId: string;
  quantidade: number;
}

/** Produto com o saldo total (soma de todas as obras) — usado na listagem `/estoque`. */
export interface ProdutoComSaldo extends Produto {
  saldoTotal: number;
}

/** Ficha completa do produto — usada em `/estoque/[id]`. */
export interface ProdutoDetalhado extends Produto {
  saldoTotal: number;
  saldosPorObra: SaldoPorObra[];
}
