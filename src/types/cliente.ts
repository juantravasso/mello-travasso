export type TipoPessoaCliente = "pf" | "pj";
export type IndicativoIE = "contribuinte" | "isento" | "nao_contribuinte";
export type MoedaCliente = "BRL" | "USD" | "EUR";
export type TipoEmailCliente = "diversos" | "financeiro" | "cobranca" | "nfe";

export interface Cliente {
  id: string;
  /** Sequencial por empresa (00000001…), nunca reaproveitado. */
  codigo: number;
  /** AAAA-MM-DD */
  dataCadastro: string;
  tipoPessoa: TipoPessoaCliente;
  /** CPF ou CNPJ, só dígitos. Obrigatório e único por empresa. */
  documento: string;
  razaoSocial: string;
  nomeFantasia?: string;
  /** AAAA-MM-DD */
  aniversario?: string;
  indicativoIE?: IndicativoIE;
  inscricaoEstadual?: string;
  inscricaoMunicipal?: string;
  unidadeNegocio?: string;
  moeda: MoedaCliente;
  contato?: string;
  grupo?: string;
  conceito?: string;
  cep?: string;
  logradouro?: string;
  numero?: string;
  complemento?: string;
  bairro?: string;
  cidade?: string;
  estado?: string;
  referencia?: string;
  telefone?: string;
  fax?: string;
  email?: string;
  tipoEmail?: TipoEmailCliente;
  recebeEmailAutomatico: boolean;
  observacao?: string;
  criadoEm: string;
  atualizadoEm: string;
}

/** O que a pessoa preenche. Código, tipo de pessoa (vem do documento) e datas de controle o sistema define. */
export type NovoClienteInput = Omit<Cliente, "id" | "codigo" | "tipoPessoa" | "dataCadastro" | "moeda" | "recebeEmailAutomatico" | "criadoEm" | "atualizadoEm"> & {
  dataCadastro?: string;
  moeda?: MoedaCliente;
  recebeEmailAutomatico?: boolean;
};

export interface FiltrosCliente {
  /** Procura em código, razão social, fantasia, CPF/CNPJ, contato, e-mail, telefone, endereço, cidade, grupo… */
  busca?: string;
  tipoPessoa?: TipoPessoaCliente;
  estado?: string;
  cidade?: string;
  grupo?: string;
  unidadeNegocio?: string;
  conceito?: string;
  indicativoIE?: IndicativoIE;
  moeda?: MoedaCliente;
  recebeEmailAutomatico?: boolean;
}

/** Valores já usados nos cadastros, para os filtros e as sugestões. */
export interface OpcoesClientes {
  cidades: string[];
  grupos: string[];
  unidadesNegocio: string[];
  conceitos: string[];
}
