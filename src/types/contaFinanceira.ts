export type TipoConta = "pagar" | "receber";
export type StatusConta = "em_aberto" | "baixada" | "cancelada";

/**
 * Categorias e formas de pagamento padrão (ver src/lib/categorias.ts para os
 * rótulos). Usuários podem cadastrar novas opções pela UI — por isso o tipo
 * é `string`, não uma união literal fechada; os catálogos completos (padrão
 * + personalizados) vêm de CatalogoRepositorio.
 */
export type CategoriaContaPagar = string;
export type CategoriaContaReceber = string;
export type CategoriaConta = string;
export type FormaPagamento = string;

export type TipoEventoHistorico = "criacao" | "edicao" | "baixa" | "baixa_parcial" | "estorno" | "cancelamento";

export interface EventoHistorico {
  id: string;
  tipo: TipoEventoHistorico;
  usuario: string;
  data: string; // ISO datetime
  detalhes?: string;
}

export interface ParcelaInfo {
  numero: number;
  totalParcelas: number;
}

/** Parte do valor da conta que pertence a um destino (projeto ou Depósito). */
export interface RateioDaConta {
  obraId: string;
  valor: number;
}

export interface ContaFinanceira {
  id: string;
  tipo: TipoConta;
  /** Projeto da conta; numa nota rateada é o destino com a maior parte (veja `rateios`). */
  obraId?: string;
  valor: number;
  /** Presente só quando a nota foi dividida entre mais de um destino, ou foi para outro destino que não o projeto da conta. A soma é `valor`. */
  rateios?: RateioDaConta[];
  dataLancamento: string; // ISO date — quando o lançamento foi registrado
  dataVencimento: string; // ISO date — data prevista (pagamento ou recebimento)
  dataBaixa?: string; // ISO date — quando efetivamente paga/recebida
  status: StatusConta;
  favorecidoOuCliente: string;
  /** Referência ao cadastro de fornecedores (ver src/types/fornecedor.ts) — só se aplica a contas do tipo "pagar". */
  fornecedorId?: string;
  descricao: string;
  categoria?: CategoriaConta;
  formaPagamento?: FormaPagamento;
  observacao?: string;
  /** Conta bancária por onde o dinheiro passou na baixa. */
  contaBancariaId?: string;
  contaBancariaNome?: string;
  /** Entrada ou saída lançada direto no banco. */
  movimentoAvulso?: boolean;
  /** Acréscimos e desconto da baixa: `valor` já é o total que saiu ou entrou. */
  juros?: number;
  multa?: number;
  desconto?: number;
  /** Quando a baixa foi dividida em várias formas ou contas. */
  partesBaixa?: { formaPagamento?: string; contaBancariaNome?: string; valor: number }[];
  comprovanteUrl: string;
  origemNotaFiscal: boolean;
  notaFiscalId?: string; // referencia ao registro de NF quando origemNotaFiscal = true
  /**
   * true quando o lançamento foi criado rapidamente (ex.: foto de comprovante
   * no campo) e ainda precisa que alguém complete categoria, forma de
   * pagamento e observação depois. Lançamentos manuais já nascem completos.
   */
  precisaCompletarCadastro: boolean;
  /** Presente quando este lançamento é uma parcela de um pagamento parcelado. */
  parcelamentoId?: string;
  parcela?: ParcelaInfo;
  /** Motivo informado ao cancelar (quando status === "cancelada"). */
  motivoCancelamento?: string;
  historico: EventoHistorico[];
  criadoEm: string; // ISO datetime
  atualizadoEm: string; // ISO datetime
}

export type NovaContaFinanceiraInput = Omit<
  ContaFinanceira,
  "id" | "status" | "dataBaixa" | "historico" | "motivoCancelamento" | "criadoEm" | "atualizadoEm" | "contaBancariaId" | "contaBancariaNome" | "movimentoAvulso" | "juros" | "multa" | "desconto" | "partesBaixa"
>;

export interface FiltrosContaFinanceira {
  obraId?: string;
  status?: StatusConta;
  dataInicio?: string; // ISO date
  dataFim?: string; // ISO date
  categoria?: CategoriaConta;
  fornecedorId?: string;
  precisaCompletarCadastro?: boolean;
  busca?: string; // texto livre sobre favorecidoOuCliente/descricao
}

export interface BaixarContaInput {
  contaId: string;
  dataBaixa: string; // ISO date
  /** Sem ela, vale a conta padrão da forma de pagamento. */
  contaBancariaId?: string;
  /** Principal baixado agora; sem isto, tudo que está em aberto. */
  valor?: number;
  juros?: number;
  multa?: number;
  desconto?: number;
  /** Forma com que foi pago (troca a forma da conta). */
  formaPagamento?: string;
  /** Novo vencimento do que continuar em aberto numa baixa parcial. */
  novoVencimento?: string;
  /** Baixa dividida: a soma tem de fechar principal + juros + multa − desconto. */
  partes?: { formaPagamento?: string; contaBancariaId?: string; valor: number }[];
}

export interface BaixarContasEmLoteInput {
  contaIds: string[];
  dataBaixa: string; // ISO date
  /** Sem ela, vale a conta padrão da forma de pagamento. */
  contaBancariaId?: string;
}

export interface ResultadoBaixaEmLote {
  baixadas: number;
  /** Selecionadas que não estavam mais em aberto (já pagas, canceladas) e por isso ficaram como estavam. */
  ignoradas: number;
}

export interface CancelarContaInput {
  contaId: string;
  motivo?: string;
}

/**
 * RF-07 do PRD de estoque: cancelar uma conta tenta reverter o estoque que
 * entrou pelos itens dela. `avisoEstoque`, quando presente, é uma mensagem
 * pronta para exibir — o cancelamento em si nunca é bloqueado por isso.
 */
export interface ResultadoCancelamentoConta {
  conta: ContaFinanceira;
  avisoEstoque?: string;
}

export interface EstornarBaixaInput {
  contaId: string;
  motivo: string;
}
