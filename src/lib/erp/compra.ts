// Regras puras da etapa de compras: para onde vai cada parte de um item, quanto cada parte custa (com frete e outras
// despesas rateados) e como uma devolução abate as parcelas em aberto. Tudo em centavos, fechando a soma.
import { ratearConta } from "@/lib/estoque/rateio";

export interface DestinoParte {
  obraId: string;
  /** Quantidade na unidade da nota. */
  quantidade: number;
}

export interface ItemParaDistribuir {
  quantidade: number;
  fatorConversao: number;
  valorTotal: number;
  obraId: string;
  destinos?: readonly DestinoParte[];
}

export interface ParteDaCompra {
  indice: number;
  obraId: string;
  /** Na unidade do estoque (já convertida). */
  quantidade: number;
  /** Quanto esta parte custou, com a fatia dela no frete, seguro e outras despesas. */
  valorTotal: number;
  valorUnitario: number;
}

const seisCasas = (v: number) => Math.round(v * 1_000_000) / 1_000_000;

/** As partes de um item: o que foi separado para cada destino e a sobra no destino do próprio item. */
export function partesDoItem(item: Pick<ItemParaDistribuir, "quantidade" | "obraId" | "destinos">): DestinoParte[] {
  const partes = (item.destinos ?? []).filter((d) => d.quantidade > 0);
  const sobra = seisCasas(item.quantidade - partes.reduce((s, d) => s + d.quantidade, 0));
  return sobra > 0 ? [...partes, { obraId: item.obraId, quantidade: sobra }] : partes;
}

/** Quanto foi separado além do que o item tem (0 = está certo). */
export function excessoDosDestinos(item: Pick<ItemParaDistribuir, "quantidade" | "destinos">): number {
  return Math.max(0, seisCasas((item.destinos ?? []).reduce((s, d) => s + d.quantidade, 0) - item.quantidade));
}

/** Divide o total pago na compra entre as partes dos itens, na proporção do valor de cada uma. */
export function distribuirCompra(itens: readonly ItemParaDistribuir[], totalDaCompra: number): ParteDaCompra[] {
  const partes = itens.flatMap((item, indice) =>
    partesDoItem(item).map((p) => ({
      indice,
      obraId: p.obraId,
      quantidade: seisCasas(p.quantidade * item.fatorConversao),
      peso: item.quantidade > 0 ? (item.valorTotal * p.quantidade) / item.quantidade : 0,
    })),
  );
  // Cada parte entra no rateio como um destino próprio; a chave é a posição dela na lista.
  const valores = ratearConta(
    partes.map((p, i) => ({ obraId: String(i), valorTotal: p.peso })),
    totalDaCompra,
  );
  return partes.map((p, i) => {
    const valorTotal = valores[i]?.valor ?? 0;
    return { indice: p.indice, obraId: p.obraId, quantidade: p.quantidade, valorTotal, valorUnitario: p.quantidade > 0 ? seisCasas(valorTotal / p.quantidade) : 0 };
  });
}

/** Abate um valor das parcelas em aberto, começando pela que vence por último. Devolve o que não coube. */
export function abaterParcelas<T extends { id: string; centavos: number; vencimento: string }>(abertas: readonly T[], centavos: number) {
  let falta = centavos;
  const mudancas: { id: string; antes: number; depois: number }[] = [];
  for (const p of [...abertas].sort((a, b) => b.vencimento.localeCompare(a.vencimento))) {
    if (falta <= 0) break;
    const tira = Math.min(p.centavos, falta);
    if (tira <= 0) continue;
    falta -= tira;
    mudancas.push({ id: p.id, antes: p.centavos, depois: p.centavos - tira });
  }
  return { mudancas, sobra: falta };
}

/**
 * Novo rateio de uma parcela que foi reduzida: o desconto sai primeiro da parte que está em depósito (a mercadoria
 * devolvida saiu de lá); só o que passar disso reduz os projetos, na proporção.
 */
export function reduzirRateio<T extends { obraId: string; centavos: number }>(rateios: readonly T[], novoTotal: number, depositos: ReadonlySet<string>): { obraId: string; centavos: number }[] {
  let tirar = rateios.reduce((s, r) => s + r.centavos, 0) - novoTotal;
  const semDeposito = rateios.map((r) => {
    if (!depositos.has(r.obraId) || tirar <= 0) return { obraId: r.obraId, centavos: r.centavos };
    const corte = Math.min(r.centavos, tirar);
    tirar -= corte;
    return { obraId: r.obraId, centavos: r.centavos - corte };
  });
  const restantes = semDeposito.filter((r) => r.centavos > 0);
  if (tirar <= 0) return restantes;
  return ratearConta(
    restantes.map((r) => ({ obraId: r.obraId, valorTotal: r.centavos / 100 })),
    novoTotal / 100,
  ).map((r) => ({ obraId: r.obraId, centavos: Math.round(r.valor * 100) }));
}
