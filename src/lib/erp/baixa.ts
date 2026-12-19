// Regras puras da baixa (como no ERP de referência): parcial, juros, multa, desconto e divisão em partes.
// Tudo em centavos inteiros.

export interface PedidoDeBaixa {
  /** Quanto está em aberto na conta. */
  aberto: number;
  /** Principal que está sendo baixado agora. */
  principal: number;
  juros: number;
  multa: number;
  desconto: number;
  /** Valores de cada parte, quando a baixa é dividida. Vazio = uma só. */
  partes: number[];
}

export type ResultadoDaBaixa = { ok: true; total: number; restante: number } | { ok: false; erro: string };

const real = (centavos: number) => (centavos / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

export function calcularBaixa(p: PedidoDeBaixa): ResultadoDaBaixa {
  if (!Number.isSafeInteger(p.principal) || p.principal <= 0) return { ok: false, erro: "Digite o valor." };
  if (p.principal > p.aberto) return { ok: false, erro: `O valor passou do que está em aberto (${real(p.aberto)}).` };
  if ([p.juros, p.multa, p.desconto].some((v) => !Number.isSafeInteger(v) || v < 0)) return { ok: false, erro: "Juros, multa e desconto não podem ser negativos." };
  const total = p.principal + p.juros + p.multa - p.desconto;
  if (total <= 0) return { ok: false, erro: "O desconto não pode zerar o valor." };
  if (p.partes.length > 10) return { ok: false, erro: "Use no máximo 10 formas de pagamento." };
  if (p.partes.length > 0) {
    if (p.partes.some((v) => !Number.isSafeInteger(v) || v <= 0)) return { ok: false, erro: "Digite o valor de cada forma." };
    const soma = p.partes.reduce((s, v) => s + v, 0);
    if (soma !== total) return { ok: false, erro: soma < total ? `Faltam ${real(total - soma)} para fechar ${real(total)}.` : `Passou ${real(soma - total)} de ${real(total)}.` };
  }
  return { ok: true, total, restante: p.aberto - p.principal };
}
