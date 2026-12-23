import { rotulosFormaPagamento } from "@/lib/categorias";
import type { DadosNfe } from "@/lib/nfe/lerNfe";
import { formatarNumeroCompra, totalDoItem, totaisDaCompra } from "@/lib/compras";
import { parcelasSugeridas } from "@/lib/erp/orcamento";
import { opcoesDeProduto } from "@/lib/estoque/buscaProduto";
import type { CompraDetalhe, EntradaCompra, ItemCompra, ParcelaCompra } from "@/types";

// Compra conversada pelo WhatsApp: regras puras (XML da nota → entrada da compra, parcelamento e o texto que a pessoa
// lê). A compra em rascunho é o estado da conversa: nada entra no estoque nem nas contas antes de efetivar.

/** Mesma montagem da tela de importar XML: fornecedor, itens, frete, despesas e as parcelas da cobrança da nota. */
export function compraDaNfe(nfe: DadosNfe, opcoes: { destinoId: string; hoje: string; comprovanteUrl?: string }): EntradaCompra {
  return {
    origem: "xml",
    fornecedorNome: (nfe.fornecedorFantasia || nfe.fornecedorNome).slice(0, 200),
    numeroNf: nfe.numeroNf || undefined,
    serie: nfe.serie || undefined,
    chaveAcesso: /^\d{44}$/.test(nfe.chaveAcesso) ? nfe.chaveAcesso : undefined,
    dataEmissao: nfe.dataEmissao || undefined,
    dataCompra: nfe.dataEmissao || opcoes.hoje,
    obraId: opcoes.destinoId,
    frete: nfe.frete,
    seguro: nfe.seguro,
    outrasDespesas: nfe.outrasDespesas,
    parcelas: nfe.parcelas.length > 0 ? nfe.parcelas : undefined,
    comprovanteUrl: opcoes.comprovanteUrl ?? "",
    itens: nfe.itens.slice(0, 200).map((i) => ({
      descricao: i.descricao.slice(0, 300),
      codigoFornecedor: i.codigoFornecedor || undefined,
      ncm: i.ncm || undefined,
      codigoBarras: i.codigoBarras || undefined,
      unidade: i.unidade || "un",
      quantidade: i.quantidade,
      valorUnitario: i.valorUnitario,
      desconto: i.desconto,
      valorTotal: totalDoItem(i.quantidade, i.valorUnitario, i.desconto),
      obraId: opcoes.destinoId,
    })),
  };
}

export function totalDaEntrada(e: Pick<EntradaCompra, "itens" | "frete" | "seguro" | "outrasDespesas">): number {
  const itens = e.itens.map((i) => ({ ...i, valorTotal: totalDoItem(i.quantidade, i.valorUnitario, i.desconto) }));
  return totaisDaCompra(itens, e.frete, e.seguro, e.outrasDespesas).valorTotal;
}

/**
 * Parcelas depois de uma mudança: com pedido novo (quantidade ou primeiro vencimento), refaz; sem pedido, mantém as
 * datas se o total não mudou e redivide se mudou. Uma parcela só guarda o vencimento escolhido.
 */
export function ajustarParcelas(
  atuais: readonly ParcelaCompra[],
  total: number,
  dataCompra: string,
  pedido: { quantas?: number; primeiroVencimento?: string },
): ParcelaCompra[] | undefined {
  const centavos = (v: number) => Math.round(v * 100);
  if (pedido.quantas === undefined && pedido.primeiroVencimento === undefined) {
    if (atuais.length === 0) return undefined;
    if (centavos(atuais.reduce((s, p) => s + p.valor, 0)) === centavos(total)) return [...atuais];
  }
  if (total <= 0) return undefined;
  const quantas = pedido.quantas ?? Math.max(1, atuais.length);
  return parcelasSugeridas(total, quantas, pedido.primeiroVencimento ?? atuais[0]?.dataVencimento ?? dataCompra);
}

export const real = (v: number) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const dataBr = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}`;
const numeroBr = (v: number) => v.toLocaleString("pt-BR", { maximumFractionDigits: 3 });
const curto = (t: string, max = 45) => (t.length > max ? `${t.slice(0, max - 1)}…` : t);

const MAX_ITENS_NO_TEXTO = 30;

export interface NomesDaCompra {
  produtos: ReadonlyMap<string, string>;
  locais: ReadonlyMap<string, string>;
  /** Por descrição do item sem produto: os do catálogo que contêm o que foi dito. A pessoa escolhe ou cadastra um novo. */
  opcoes?: ReadonlyMap<string, string[]>;
}

function linhaDoItem(item: ItemCompra, indice: number, geral: string, nomes: NomesDaCompra): string {
  const produto = item.produtoId ? (nomes.produtos.get(item.produtoId) ?? "produto") : null;
  const partes = [`${indice + 1}. ${curto(item.descricao)} — ${numeroBr(item.quantidade)} ${item.unidade ?? "un"} × ${real(item.valorUnitario)}`];
  const opcoes = produto ? [] : (nomes.opcoes?.get(item.descricao) ?? []);
  if (opcoes.length > 0) partes.push("   ❓ *Qual produto é?*", ...opcoesDeProduto(opcoes, { recuo: "   " }));
  else if (!produto) partes.push("   → _produto novo_ (será cadastrado)");
  else if (produto.toLowerCase() !== item.descricao.toLowerCase()) partes.push(`   → ${curto(produto)}`);
  const fator = item.fatorConversao ?? 1;
  if (fator !== 1) partes.push(`   → 1 ${item.unidade ?? "un"} = ${numeroBr(fator)} no estoque (${numeroBr(item.quantidade * fator)})`);
  for (const d of item.destinos ?? []) partes.push(`   → ${numeroBr(d.quantidade)} para ${nomes.locais.get(d.obraId) ?? "projeto"}`);
  if (item.obraId !== geral) partes.push(`   → ${(item.destinos?.length ?? 0) > 0 ? "restante" : "vai"} para ${nomes.locais.get(item.obraId) ?? "projeto"}`);
  return partes.join("\n");
}

/** O rascunho por extenso, como a pessoa confere na conversa. */
export function textoDaCompra(c: CompraDetalhe, nomes: NomesDaCompra): string {
  const itens = c.itens.slice(0, MAX_ITENS_NO_TEXTO).map((i, n) => linhaDoItem(i, n, c.obraId, nomes));
  if (c.itens.length > MAX_ITENS_NO_TEXTO) itens.push(`… e mais ${c.itens.length - MAX_ITENS_NO_TEXTO} itens`);
  const acrescimos = c.frete + c.seguro + c.outrasDespesas;
  const pagamento =
    c.parcelas.length > 1
      ? `${c.parcelas.length}x: ${c.parcelas.map((p) => `${real(p.valor)} em ${dataBr(p.dataVencimento)}`).join(", ")}`
      : c.parcelas.length === 1
        ? `vence ${dataBr(c.parcelas[0]!.dataVencimento)}`
        : `à vista, ${dataBr(c.dataCompra)}`;
  return [
    `*Compra ${formatarNumeroCompra(c.numero)}* (rascunho)`,
    `Fornecedor: ${c.fornecedorNome}${c.numeroNf ? ` · NF ${c.numeroNf}` : ""}`,
    `Data: ${dataBr(c.dataCompra)} · Destino: ${nomes.locais.get(c.obraId) ?? "Depósito"}`,
    "",
    ...itens,
    "",
    ...(acrescimos > 0 ? [`Frete e despesas: ${real(acrescimos)}`] : []),
    `*Total: ${real(c.valorTotal)}*`,
    `Pagamento: ${pagamento}${c.formaPagamento ? ` (${(rotulosFormaPagamento as Record<string, string>)[c.formaPagamento] ?? c.formaPagamento})` : ""}`,
  ].join("\n");
}

/** Como mexer no rascunho, em linguagem do dia a dia. */
/** O que responder quando há item com mais de um produto possível. */
export function comoEscolher(itens: readonly number[]): string {
  const n = itens[0]!;
  return itens.length === 1
    ? "Responda só a letra do produto. Para cadastrar um novo, diga o nome completo (tipo, marca e tamanho)."
    : `Responda o número do item e a letra (ex.: “${n}a, ${itens[1]}b”). Para cadastrar um novo, diga o nome completo. Se nenhum existir, escreva “cadastra todos como novos”.`;
}

/** O rascunho mais o que a pessoa pode fazer agora. Com produto a escolher, só isso: concluir vem depois. */
export const comOrientacao = (texto: string, aviso?: string) => [texto, ...(aviso ? [aviso] : []), ...(texto.includes("❓") ? [] : [COMO_AJUSTAR])].join("\n\n");

export const COMO_AJUSTAR =
  "Para mudar algo, é só dizer (por texto ou áudio): “o 2 é Cimento CP II”, “a caixa tem 12”, “tudo para a obra Barra”, “em 3x, a primeira dia 10”.\nEstando certo, escreva *CONCLUIR*.";
