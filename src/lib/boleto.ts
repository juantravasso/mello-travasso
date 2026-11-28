// Leitura da linha digitável ou do código de barras de um boleto, sem rede e sem IA: os dígitos verificadores
// confirmam que nada foi digitado errado, e valor e vencimento saem do próprio código (a IA nunca transcreve número).
//
// - Boleto bancário (cobrança): 47 dígitos na linha digitável, 44 no código de barras.
// - Arrecadação (contas de consumo, tributos; começa com 8): 48 dígitos na linha, 44 no código. Não tem vencimento
//   padronizado no código.
//
// Fator de vencimento: dias desde 07/10/1997; como só tem 4 dígitos, chegou a 9999 em 21/02/2025 e recomeçou em 1000
// em 22/02/2025 (regra FEBRABAN). O mesmo fator vale para duas datas: fica a mais próxima de hoje.

export type TipoBoleto = "bancario" | "arrecadacao";

export interface BoletoLido {
  tipo: TipoBoleto;
  /** Código de barras (44 dígitos). */
  codigoBarras: string;
  /** Linha digitável formatada, como impressa no boleto. */
  linhaDigitavel: string;
  /** Em reais; null quando o boleto não traz o valor no código (valor em aberto). */
  valor: number | null;
  /** aaaa-mm-dd; null quando o código não traz vencimento. */
  vencimento: string | null;
  /** Código do banco (3 dígitos), só no bancário. */
  banco: string | null;
}

export type ErroBoleto = "formato" | "digito";

const soDigitos = (t: string) => t.replace(/\D/g, "");

/** Módulo 10 (pesos 2,1,2,1… da direita para a esquerda, somando os algarismos de cada produto). */
export function modulo10(numero: string): number {
  let soma = 0;
  let peso = 2;
  for (let i = numero.length - 1; i >= 0; i--) {
    const p = Number(numero[i]) * peso;
    soma += p > 9 ? Math.floor(p / 10) + (p % 10) : p;
    peso = peso === 2 ? 1 : 2;
  }
  return (10 - (soma % 10)) % 10;
}

function somaModulo11(numero: string): number {
  let soma = 0;
  let peso = 2;
  for (let i = numero.length - 1; i >= 0; i--) {
    soma += Number(numero[i]) * peso;
    peso = peso === 9 ? 2 : peso + 1;
  }
  return soma % 11;
}

/** DV geral do boleto bancário: 11 − resto; 0, 10 e 11 viram 1. */
export function modulo11Bancario(numero: string): number {
  const dv = 11 - somaModulo11(numero);
  return dv === 0 || dv === 10 || dv === 11 ? 1 : dv;
}

/** DV da arrecadação em módulo 11: resto 0 ou 1 vira 0. */
export function modulo11Arrecadacao(numero: string): number {
  const resto = somaModulo11(numero);
  return resto === 0 || resto === 1 ? 0 : 11 - resto;
}

const DIA_MS = 86_400_000;
const BASE_ANTIGA = Date.UTC(1997, 9, 7);
const BASE_NOVA = Date.UTC(2025, 1, 22);

/** Vencimento pelo fator, escolhendo entre o ciclo antigo e o novo a data mais próxima de `hoje` (aaaa-mm-dd). */
export function vencimentoDoFator(fator: number, hoje: string): string | null {
  if (!Number.isInteger(fator) || fator < 1000 || fator > 9999) return null;
  const ref = Date.parse(`${hoje}T00:00:00Z`);
  const candidatos = [BASE_ANTIGA + fator * DIA_MS, BASE_NOVA + (fator - 1000) * DIA_MS];
  const melhor = candidatos.reduce((a, b) => (Math.abs(b - ref) < Math.abs(a - ref) ? b : a));
  return new Date(melhor).toISOString().slice(0, 10);
}

function lerBancario(codigo: string, hoje: string): BoletoLido | ErroBoleto {
  const semDv = codigo.slice(0, 4) + codigo.slice(5);
  if (modulo11Bancario(semDv) !== Number(codigo[4])) return "digito";
  const fator = Number(codigo.slice(5, 9));
  const centavos = Number(codigo.slice(9, 19));
  const campo1 = codigo.slice(0, 4) + codigo.slice(19, 24);
  const campo2 = codigo.slice(24, 34);
  const campo3 = codigo.slice(34, 44);
  const linha = [
    `${campo1.slice(0, 5)}.${campo1.slice(5)}${modulo10(campo1)}`,
    `${campo2.slice(0, 5)}.${campo2.slice(5)}${modulo10(campo2)}`,
    `${campo3.slice(0, 5)}.${campo3.slice(5)}${modulo10(campo3)}`,
    codigo[4],
    codigo.slice(5, 19),
  ].join(" ");
  return {
    tipo: "bancario",
    codigoBarras: codigo,
    linhaDigitavel: linha,
    valor: centavos > 0 ? centavos / 100 : null,
    vencimento: fator === 0 ? null : vencimentoDoFator(fator, hoje),
    banco: codigo.slice(0, 3),
  };
}

function dvArrecadacao(codigo: string): (bloco: string) => number {
  return codigo[2] === "6" || codigo[2] === "7" ? modulo10 : modulo11Arrecadacao;
}

function lerArrecadacao(codigo: string): BoletoLido | ErroBoleto {
  if (!"6789".includes(codigo[2])) return "formato";
  const dv = dvArrecadacao(codigo);
  if (dv(codigo.slice(0, 3) + codigo.slice(4)) !== Number(codigo[3])) return "digito";
  // 6 e 8: valor efetivo em reais; 7 e 9: valor de referência (quantidade de moeda), que não é o que se paga.
  const centavos = Number(codigo.slice(4, 15));
  const blocos = [0, 11, 22, 33].map((i) => codigo.slice(i, i + 11));
  return {
    tipo: "arrecadacao",
    codigoBarras: codigo,
    linhaDigitavel: blocos.map((b) => `${b}-${dv(b)}`).join(" "),
    valor: (codigo[2] === "6" || codigo[2] === "8") && centavos > 0 ? centavos / 100 : null,
    vencimento: null,
    banco: null,
  };
}

/**
 * Lê uma linha digitável (47 ou 48 dígitos) ou código de barras (44), com ou sem pontos e espaços. Confere todos os
 * dígitos verificadores: um algarismo trocado devolve "digito"; tamanho errado devolve "formato".
 */
export function lerBoleto(entrada: string, hoje: string): BoletoLido | ErroBoleto {
  const d = soDigitos(entrada);
  if (d.length === 44) return d[0] === "8" ? lerArrecadacao(d) : lerBancario(d, hoje);
  if (d.length === 47) {
    const campos: [string, number][] = [
      [d.slice(0, 9), 9],
      [d.slice(10, 20), 20],
      [d.slice(21, 31), 31],
    ];
    if (campos.some(([campo, i]) => modulo10(campo) !== Number(d[i]))) return "digito";
    const codigo = d.slice(0, 4) + d[32] + d.slice(33, 47) + d.slice(4, 9) + d.slice(10, 20) + d.slice(21, 31);
    return lerBancario(codigo, hoje);
  }
  if (d.length === 48 && d[0] === "8") {
    const blocos = [0, 12, 24, 36].map((i) => d.slice(i, i + 12));
    const codigo = blocos.map((b) => b.slice(0, 11)).join("");
    if (!"6789".includes(codigo[2])) return "formato";
    const dv = dvArrecadacao(codigo);
    if (blocos.some((b) => dv(b.slice(0, 11)) !== Number(b[11]))) return "digito";
    return lerArrecadacao(codigo);
  }
  return "formato";
}

/** Há uma sequência que parece linha digitável ou código de barras no texto (44 a 48 dígitos, com separadores)? */
export function pareceBoleto(texto: string): string | null {
  const m = texto.match(/\d[\d.\s-]{42,70}\d/);
  if (!m) return null;
  const n = soDigitos(m[0]).length;
  return n >= 44 && n <= 48 ? m[0] : null;
}
