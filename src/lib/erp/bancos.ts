// Regras puras das contas bancárias: validação e extrato. Valores em centavos inteiros.

export const TIPOS_CONTA_BANCARIA = [
  { chave: "dinheiro", rotulo: "Dinheiro (caixa)" },
  { chave: "banco", rotulo: "Conta bancária" },
  { chave: "cofre", rotulo: "Cofre" },
  { chave: "aplicacao", rotulo: "Aplicação" },
] as const;

export type TipoContaBancaria = (typeof TIPOS_CONTA_BANCARIA)[number]["chave"];

export type TipoLinhaExtrato = "recebimento" | "pagamento" | "entrada" | "saida" | "transferencia";

export interface LinhaExtrato {
  id: string;
  /** AAAA-MM-DD */
  data: string;
  criadoEm: string;
  tipo: TipoLinhaExtrato;
  descricao: string;
  pessoa: string;
  /** Com sinal: positivo entra na conta, negativo sai. */
  centavos: number;
  /** Já conferida com o extrato do banco. */
  conferido?: boolean;
}

export interface Extrato {
  saldoAnterior: number;
  entradas: number;
  saidas: number;
  saldoFinal: number;
  linhas: (LinhaExtrato & { saldo: number })[];
}

/** Saldo de uma conta: o inicial mais tudo que se moveu a partir da data dele. */
export function saldoDaConta(saldoInicial: number, dataSaldoInicial: string, linhas: { data: string; centavos: number }[]): number {
  return linhas.reduce((s, l) => (l.data >= dataSaldoInicial ? s + l.centavos : s), saldoInicial);
}

/** Extrato do período (datas inclusivas), com o saldo depois de cada linha. */
export function montarExtrato(saldoInicial: number, dataSaldoInicial: string, linhas: LinhaExtrato[], de: string, ate: string): Extrato {
  const validas = linhas.filter((l) => l.data >= dataSaldoInicial).sort((a, b) => a.data.localeCompare(b.data) || a.criadoEm.localeCompare(b.criadoEm));
  const saldoAnterior = saldoDaConta(saldoInicial, dataSaldoInicial, validas.filter((l) => l.data < de));
  let saldo = saldoAnterior;
  let entradas = 0;
  let saidas = 0;
  const doPeriodo = validas
    .filter((l) => l.data >= de && l.data <= ate)
    .map((l) => {
      saldo += l.centavos;
      if (l.centavos > 0) entradas += l.centavos;
      else saidas -= l.centavos;
      return { ...l, saldo };
    });
  return { saldoAnterior, entradas, saidas, saldoFinal: saldo, linhas: doPeriodo };
}
