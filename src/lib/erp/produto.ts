/** Regras puras do cadastro de produto: preço × margem sobre o último custo, filtros e ordenação da lista. */
import type { ProdutoDoCatalogo } from "@/types";

const centavos = (v: number) => Math.round(Number((v * 100).toFixed(6))) / 100;

/** Preço de venda que dá a margem (em %) sobre o custo. Sem custo não há o que calcular. */
export function precoPelaMargem(custo: number | undefined, margem: number): number | undefined {
  return custo && custo > 0 ? centavos(custo * (1 + margem / 100)) : undefined;
}

/** Margem (em %, duas casas) que o preço representa sobre o custo. */
export function margemDoPreco(custo: number | undefined, preco: number): number | undefined {
  return custo && custo > 0 ? centavos(((preco - custo) / custo) * 100) : undefined;
}

/** "1.234,56" ou "1234.56" → número; vazio ou inválido → undefined. */
export function lerNumero(texto: string): number | undefined {
  const t = texto.trim();
  if (!t) return undefined;
  const n = Number(t.includes(",") ? t.replace(/\./g, "").replace(",", ".") : t);
  return Number.isFinite(n) ? n : undefined;
}

export type SituacaoProduto = "ativos" | "inativos" | "todos";
export type OrdemProduto = "nome" | "codigo" | "estoque" | "custo" | "preco" | "ultimaCompra";

export interface FiltrosProduto {
  texto: string;
  categoria: string;
  marca: string;
  situacao: SituacaoProduto;
  ordem: OrdemProduto;
  direcao: "asc" | "desc";
}

export const FILTROS_PRODUTO: FiltrosProduto = { texto: "", categoria: "", marca: "", situacao: "ativos", ordem: "nome", direcao: "asc" };

const semAcento = (t: string) => t.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

export function filtrarProdutos(produtos: ProdutoDoCatalogo[], f: FiltrosProduto): ProdutoDoCatalogo[] {
  const termos = semAcento(f.texto).split(/\s+/).filter(Boolean);
  const sinal = f.direcao === "asc" ? 1 : -1;
  const texto = (a: string | undefined, b: string | undefined) => (a ?? "").localeCompare(b ?? "", "pt-BR", { numeric: true });
  const numero = (a: number | undefined, b: number | undefined) => (a ?? -Infinity) - (b ?? -Infinity) || 0;
  const comparar: Record<OrdemProduto, (a: ProdutoDoCatalogo, b: ProdutoDoCatalogo) => number> = {
    nome: (a, b) => texto(a.nome, b.nome),
    codigo: (a, b) => texto(a.sku, b.sku),
    estoque: (a, b) => numero(a.saldoTotal, b.saldoTotal),
    custo: (a, b) => numero(a.ultimoCusto, b.ultimoCusto),
    preco: (a, b) => numero(a.precoVenda, b.precoVenda),
    ultimaCompra: (a, b) => texto(a.ultimaCompra, b.ultimaCompra),
  };
  return produtos
    .filter((p) => f.situacao === "todos" || p.ativo === (f.situacao === "ativos"))
    .filter((p) => !f.categoria || p.categoria === f.categoria)
    .filter((p) => !f.marca || p.marca === f.marca)
    .filter((p) => {
      const alvo = semAcento([p.nome, p.sku, p.referencia, p.codigoBarras, ...p.codigosBarrasExtras, p.ncm, p.tipo, p.setor].filter(Boolean).join(" "));
      return termos.every((t) => alvo.includes(t));
    })
    .sort((a, b) => comparar[f.ordem](a, b) * sinal || texto(a.nome, b.nome));
}
