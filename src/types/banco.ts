import type { Extrato, TipoContaBancaria } from "@/lib/erp/bancos";

export interface ContaBancariaResumo {
  id: string;
  nome: string;
  tipo: TipoContaBancaria;
  banco: string;
  agencia: string;
  numero: string;
  saldoInicial: number;
  dataSaldoInicial: string;
  saldo: number;
  ativa: boolean;
  /** Formas de pagamento que já caem nesta conta. */
  formas: string[];
}

/** Baixa feita sem conta definida, que ainda não entra em saldo nenhum. */
export interface BaixaSemConta {
  id: string;
  tipo: "pagar" | "receber";
  data: string;
  descricao: string;
  pessoa: string;
  valor: number;
}

export interface PainelBancos {
  contas: ContaBancariaResumo[];
  semConta: BaixaSemConta[];
  /** Só o dono cria contas e muda saldo inicial. */
  dono: boolean;
}

/** Valores do extrato em centavos. */
/** `saldoConferido`: saldo inicial mais o que já foi conferido com o banco, até o fim do período (centavos). */
export type ExtratoBancario = Extrato & { saldoConferido: number };

export interface SalvarContaBancariaInput {
  id?: string;
  nome: string;
  tipo: TipoContaBancaria;
  banco?: string;
  agencia?: string;
  numero?: string;
  saldoInicial: number;
  dataSaldoInicial: string;
  ativa?: boolean;
  formas: string[];
}

export interface MovimentoBancarioInput {
  tipo: "entrada" | "saida";
  contaBancariaId: string;
  valor: number;
  data: string;
  descricao: string;
  pessoa?: string;
  categoria: string;
  obraId?: string;
}

export interface TransferenciaInput {
  origemId: string;
  destinoId: string;
  valor: number;
  data: string;
  descricao?: string;
}

export interface OpcoesDeContaBancaria {
  contas: { id: string; nome: string }[];
  /** forma de pagamento -> conta que já vem escolhida */
  padraoPorForma: Record<string, string>;
}
