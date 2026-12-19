// O banco guarda dinheiro em centavos inteiros; o resto do sistema trabalha em reais. A conversão acontece só aqui,
// na entrada e na saída do banco. Preço unitário e custo continuam com mais casas e não passam por esta conversão.

export function paraCentavos(reais: number): number {
  if (!Number.isFinite(reais)) throw new Error("Valor em dinheiro inválido.");
  // toFixed(6) desfaz o erro binário antes de arredondar (1.005 * 100 = 100.49999999999999).
  const c = Number((Math.abs(reais) * 100).toFixed(6));
  const inteiro = Math.round(c);
  return reais < 0 && inteiro !== 0 ? -inteiro : inteiro;
}

export function deCentavos(centavos: bigint | number): number {
  return Number(centavos) / 100;
}

export const paraCentavosOpcional = (reais: number | null | undefined) => (reais === null || reais === undefined ? reais : paraCentavos(reais));

export const deCentavosOpcional = (centavos: bigint | number | null | undefined) => (centavos === null || centavos === undefined ? undefined : deCentavos(centavos));

/** Para gravar um objeto validado: troca o campo em reais pela coluna em centavos (ausente continua ausente). */
export function comCentavos<T extends object, K extends string>(dados: T, campo: K) {
  const { [campo]: reais, ...resto } = dados as T & Partial<Record<K, number | null>>;
  return { ...resto, ...(reais !== undefined ? { [`${campo}Centavos`]: paraCentavosOpcional(reais as number | null) } : {}) } as Omit<T, K> & Partial<Record<`${K}Centavos`, number>>;
}
