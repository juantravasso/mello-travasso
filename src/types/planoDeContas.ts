import type { TipoConta } from "./contaFinanceira";

export interface ContaPlano {
  /** Valor gravado na categoria do lançamento. */
  chave: string;
  tipo: TipoConta;
  codigo: string;
  nome: string;
  grupo: string;
  linhaDre: string;
  ativo: boolean;
  /** Vem com o sistema (pode mudar e desativar) ou foi criada pela empresa. */
  padrao: boolean;
}

export interface SalvarContaPlanoInput {
  /** Ausente ao criar. */
  chave?: string;
  tipo: TipoConta;
  codigo?: string;
  nome: string;
  grupo?: string;
  linhaDre?: string;
  ativo?: boolean;
}
