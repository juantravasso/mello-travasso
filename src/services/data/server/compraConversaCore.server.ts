import "server-only";
import { prisma } from "@/lib/prisma";
import { dataLocal } from "@/lib/calendario/tempo";
import { normalizarDocumento } from "@/lib/documento";
import { lerNfe } from "@/lib/nfe/lerNfe";
import { compraDaNfe, textoDaCompra } from "@/lib/whatsapp/compraConversa";
import type { CompraDetalhe, EntradaCompra } from "@/types";
import { obterCompra, salvarCompra, sugerirIdentificacao, type ContextoCompra } from "./comprasCore.server";
import { garantirDeposito } from "./depositoCore.server";
import { ErroDeNegocio } from "./resultado.server";

// Compra montada pela conversa do WhatsApp. O rascunho é o próprio estado: tudo passa por salvarCompra e
// efetivarCompra, as mesmas regras das telas. Recebe o contexto do número vinculado (empresa nunca vem da mensagem).

/** Fornecedor pelo CNPJ/CPF ou pelo nome; sem nenhum, cadastra (como a tela faz ao ler a nota). */
export async function fornecedorDaNota(empresaId: string, nome: string, documento?: string): Promise<{ id: string; nome: string }> {
  const doc = normalizarDocumento(documento);
  const select = { id: true, nome: true } as const;
  if (doc) {
    const porDocumento = await prisma.fornecedor.findFirst({ where: { empresaId, documento: doc }, select });
    if (porDocumento) return porDocumento;
  }
  const nomeTratado = nome.trim().slice(0, 200) || "Fornecedor não identificado";
  const porNome = await prisma.fornecedor.findFirst({ where: { empresaId, nome: { equals: nomeTratado, mode: "insensitive" } }, select });
  if (porNome) return porNome;
  const agora = new Date().toISOString();
  return prisma.fornecedor.create({ data: { empresaId, nome: nomeTratado, documento: doc ?? null, criadoEm: agora, atualizadoEm: agora }, select });
}

/** Liga os itens sem produto ao catálogo (código de barras, memória do fornecedor, nome) e traz a conversão lembrada. */
export async function identificarDaConversa(ctx: ContextoCompra, entrada: EntradaCompra): Promise<void> {
  const sugestoes = await sugerirIdentificacao(ctx, {
    fornecedorId: entrada.fornecedorId,
    fornecedorNome: entrada.fornecedorNome,
    itens: entrada.itens.map((i) => ({ descricao: i.descricao, codigoFornecedor: i.codigoFornecedor, codigoBarras: i.codigoBarras })),
  });
  entrada.itens.forEach((item, i) => {
    const s = sugestoes[i];
    if (item.produtoId || !s) return;
    item.produtoId = s.produtoId;
    if (s.fatorConversao && s.fatorConversao !== 1) item.fatorConversao = s.fatorConversao;
  });
}

/** Rascunho a partir do XML da nota (arquivo mandado na conversa ou buscado na SEFAZ). */
export async function rascunhoDoXml(ctx: ContextoCompra, xml: string, fuso: string, comprovanteUrl?: string): Promise<string> {
  const nfe = lerNfe(xml);
  const destinoId = await garantirDeposito(ctx.empresaId);
  const entrada = compraDaNfe(nfe, { destinoId, hoje: dataLocal(new Date(), fuso), comprovanteUrl });
  const fornecedor = await fornecedorDaNota(ctx.empresaId, entrada.fornecedorNome, nfe.fornecedorDocumento);
  entrada.fornecedorId = fornecedor.id;
  entrada.fornecedorNome = fornecedor.nome;
  await identificarDaConversa(ctx, entrada);
  return (await salvarCompra(ctx, entrada)).id;
}

/** O rascunho pedido pelo número; sem número, o último que esta pessoa mexeu. */
export async function rascunhoDaConversa(ctx: ContextoCompra, numero?: number): Promise<CompraDetalhe> {
  const achada = await prisma.compra.findFirst({
    where: { empresaId: ctx.empresaId, status: "rascunho", ...(numero ? { numero } : { criadoPor: ctx.nome }) },
    orderBy: { atualizadoEm: "desc" },
    select: { id: true },
  });
  const compra = achada ? await obterCompra(ctx, achada.id) : null;
  if (!compra) throw new ErroDeNegocio(numero ? `Não há compra em rascunho com o número ${numero}.` : "Você não tem compra em rascunho.");
  return compra;
}

/** A compra gravada de volta no formato de entrada, para mudar um pedaço e salvar de novo. */
export function entradaDaCompra(c: CompraDetalhe): EntradaCompra {
  return {
    origem: c.origem,
    fornecedorId: c.fornecedorId,
    fornecedorNome: c.fornecedorNome,
    numeroNf: c.numeroNf,
    serie: c.serie,
    chaveAcesso: c.chaveAcesso,
    dataEmissao: c.dataEmissao,
    dataCompra: c.dataCompra,
    obraId: c.obraId,
    categoria: c.categoria,
    formaPagamento: c.formaPagamento,
    frete: c.frete,
    seguro: c.seguro,
    outrasDespesas: c.outrasDespesas,
    parcelas: c.parcelas.length > 0 ? c.parcelas : undefined,
    observacao: c.observacao,
    comprovanteUrl: c.comprovanteUrl,
    itens: c.itens.map((i) => ({
      descricao: i.descricao,
      codigoFornecedor: i.codigoFornecedor,
      ncm: i.ncm,
      codigoBarras: i.codigoBarras,
      fatorConversao: i.fatorConversao,
      unidade: i.unidade,
      quantidade: i.quantidade,
      valorUnitario: i.valorUnitario,
      desconto: i.desconto,
      valorTotal: i.valorTotal,
      obraId: i.obraId,
      destinos: i.destinos,
      produtoId: i.produtoId,
    })),
  };
}

/** O texto do rascunho com os nomes dos produtos e dos destinos. */
export async function textoDoRascunhoAtual(ctx: ContextoCompra, compra: CompraDetalhe): Promise<string> {
  const idsProduto = compra.itens.flatMap((i) => (i.produtoId ? [i.produtoId] : []));
  const [produtos, locais] = await Promise.all([
    prisma.produto.findMany({ where: { empresaId: ctx.empresaId, id: { in: idsProduto } }, select: { id: true, nome: true } }),
    prisma.obra.findMany({ where: { empresaId: ctx.empresaId }, select: { id: true, nome: true, ehDeposito: true } }),
  ]);
  return textoDaCompra(compra, {
    produtos: new Map(produtos.map((p) => [p.id, p.nome])),
    locais: new Map(locais.map((o) => [o.id, o.ehDeposito ? "Depósito" : o.nome])),
  });
}
