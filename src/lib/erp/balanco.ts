// Regras puras do balanço (como no ERP de referência). Quantidades em unidades do produto, valores em reais.

export interface LinhaDeContagem {
  /** Saldo do depósito quando o item foi contado. */
  sistema: number;
  /** null = ainda não contado: não mexe no estoque. */
  contado: number | null;
  custo: number;
}

const arredondar = (v: number, casas: number) => Math.round(v * 10 ** casas) / 10 ** casas;

/** Positivo sobrou, negativo faltou; null = não contado. */
export function diferenca(l: Pick<LinhaDeContagem, "sistema" | "contado">): number | null {
  return l.contado === null ? null : arredondar(l.contado - l.sistema, 3);
}

export function totaisDoBalanco(linhas: readonly LinhaDeContagem[]) {
  let contados = 0;
  let comDiferenca = 0;
  let semCusto = 0;
  let sobra = 0;
  let falta = 0;
  for (const linha of linhas) {
    const d = diferenca(linha);
    if (d === null) continue;
    contados += 1;
    if (d === 0) continue;
    comDiferenca += 1;
    if (!linha.custo) semCusto += 1;
    const valor = arredondar(d * linha.custo, 2);
    if (valor > 0) sobra += valor;
    else falta -= valor;
  }
  return { itens: linhas.length, contados, pendentes: linhas.length - contados, comDiferenca, semCusto, sobra: arredondar(sobra, 2), falta: arredondar(falta, 2), liquido: arredondar(sobra - falta, 2) };
}
