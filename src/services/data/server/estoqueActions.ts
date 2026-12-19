"use server";

import { prisma } from "@/lib/prisma";
import { exigirGestaoEscritaAction, exigirGestaoAction } from "@/lib/auth/dal";
import { ACESSO } from "@/lib/auth/modulos";
import { novoProdutoSchema, movimentoEstoqueSchema } from "@/lib/validacao/estoque";
import {
  paraProduto,
  paraMovimento,
  registrarMovimentoInterno,
  SaldoDivergenteError,
  SaldoInsuficienteError,
} from "./estoqueCore.server";
import { paraCentavosOpcional } from "@/lib/centavos";
import { ErroDeNegocio, executar } from "./resultado.server";
import { ultimasCompras, valorDeReferencia } from "./depositoCore.server";
import type { MovimentoEstoque, NovoMovimentoInput, NovoProdutoInput, Produto, ProdutoComSaldo, ProdutoDetalhado, ProdutoDoCatalogo, ResultadoAction } from "@/types";

/** Confere que produto e obra referenciados pertencem à empresa da sessão antes de gravar. */
async function validarReferenciasEstoque(empresaId: string, produtoId: string, obraId: string): Promise<void> {
  const [produto, obra] = await Promise.all([
    prisma.produto.findFirst({ where: { id: produtoId, empresaId } }),
    prisma.obra.findFirst({ where: { id: obraId, empresaId } }),
  ]);
  if (!produto) throw new Error("Produto não encontrado.");
  if (!obra) throw new Error("Projeto não encontrado.");
}

export async function listarProdutos(): Promise<ProdutoComSaldo[]> {
  const sessao = await exigirGestaoAction(...ACESSO.estoque);
  const [produtos, saldos] = await Promise.all([
    prisma.produto.findMany({ where: { empresaId: sessao.empresaId }, orderBy: { nome: "asc" } }),
    prisma.saldoEstoque.groupBy({
      by: ["produtoId"],
      where: { empresaId: sessao.empresaId },
      _sum: { quantidade: true },
    }),
  ]);
  const saldoPorProduto = new Map(saldos.map((s) => [s.produtoId, s._sum.quantidade ?? 0]));
  return produtos.map((p) => ({ ...paraProduto(p), saldoTotal: saldoPorProduto.get(p.id) ?? 0 }));
}

export async function obterProdutoPorId(id: string): Promise<ProdutoDetalhado | null> {
  const sessao = await exigirGestaoAction(...ACESSO.estoque);
  const produto = await prisma.produto.findFirst({ where: { id, empresaId: sessao.empresaId } });
  if (!produto) return null;

  const saldos = await prisma.saldoEstoque.findMany({ where: { produtoId: id, empresaId: sessao.empresaId } });
  return {
    ...paraProduto(produto),
    saldoTotal: saldos.reduce((soma, s) => soma + s.quantidade, 0),
    saldosPorObra: saldos.filter((s) => s.quantidade !== 0).map((s) => ({ obraId: s.obraId, quantidade: s.quantidade })),
  };
}

export async function listarMovimentos(produtoId: string): Promise<MovimentoEstoque[]> {
  const sessao = await exigirGestaoAction(...ACESSO.estoque);
  const registros = await prisma.movimentoEstoque.findMany({
    where: { produtoId, empresaId: sessao.empresaId },
    orderBy: { criadoEm: "desc" },
  });
  return registros.map(paraMovimento);
}

export async function criarProduto(input: NovoProdutoInput): Promise<Produto> {
  const sessao = await exigirGestaoEscritaAction(...ACESSO.estoque);
  const dados = await validarProduto(sessao.empresaId, input);
  const agora = new Date().toISOString();
  const registro = await prisma.produto.create({
    data: { ...dados, empresaId: sessao.empresaId, criadoEm: agora, atualizadoEm: agora },
  });
  return paraProduto(registro);
}

/**
 * Cadastra ou substitui o cadastro inteiro (campo que veio vazio fica vazio). Custo médio e saldo não passam por aqui.
 * Devolve ResultadoAction para a mensagem de erro chegar à tela também em produção.
 */
export async function salvarProduto(input: NovoProdutoInput, id?: string): Promise<ResultadoAction<Produto>> {
  if (id === undefined) return executar(() => criarProduto(input));
  return executar(async () => {
    const sessao = await exigirGestaoEscritaAction(...ACESSO.estoque);
    const dados = await validarProduto(sessao.empresaId, input, id);
    const { count } = await prisma.produto.updateMany({
      where: { id, empresaId: sessao.empresaId },
      data: { ...dados, atualizadoEm: new Date().toISOString() },
    });
    if (count === 0) throw new ErroDeNegocio("Produto não encontrado.");
    return paraProduto(await prisma.produto.findFirstOrThrow({ where: { id, empresaId: sessao.empresaId } }));
  });
}

/** Valida e converte para as colunas. Um código de barras identifica um só produto (é o que liga a nota a ele). */
async function validarProduto(empresaId: string, input: NovoProdutoInput, idAtual?: string) {
  const parsed = novoProdutoSchema.safeParse(input);
  if (!parsed.success) throw new ErroDeNegocio(parsed.error.issues[0]?.message ?? "Dados inválidos.");
  const d = parsed.data;
  const codigos = [...new Set([d.codigoBarras, ...(d.codigosBarrasExtras ?? [])].filter((c): c is string => !!c))];
  if (codigos.length > 0) {
    const dono = await prisma.produto.findFirst({
      where: { empresaId, id: idAtual ? { not: idAtual } : undefined, OR: [{ codigoBarras: { in: codigos } }, { codigosBarrasExtras: { hasSome: codigos } }] },
      select: { nome: true },
    });
    if (dono) throw new ErroDeNegocio(`Este código de barras já é do produto "${dono.nome}".`);
  }
  const bp = (v: number | undefined) => (v === undefined ? null : Math.round(v * 100));
  return {
    nome: d.nome,
    sku: d.sku || null,
    categoria: d.categoria || null,
    unidade: d.unidade || null,
    estoqueMinimo: d.estoqueMinimo ?? null,
    observacao: d.observacao || null,
    codigoBarras: codigos[0] ?? null,
    codigosBarrasExtras: codigos.slice(1),
    referencia: d.referencia || null,
    tipo: d.tipo || null,
    marca: d.marca || null,
    setor: d.setor || null,
    ativo: d.ativo ?? true,
    precoVendaCentavos: paraCentavosOpcional(d.precoVenda) ?? null,
    margemBp: bp(d.margem),
    ncm: d.ncm || null,
    cest: d.cest || null,
    origem: d.origem ?? null,
    cfop: d.cfop || null,
    cstIcms: d.cstIcms || null,
    icmsBp: bp(d.icms),
    cstPis: d.cstPis || null,
    pisBp: bp(d.pis),
    cstCofins: d.cstCofins || null,
    cofinsBp: bp(d.cofins),
    cstIpi: d.cstIpi || null,
    ipiBp: bp(d.ipi),
  };
}

/** Lista da tela de Produtos: cadastro, saldo somado e última compra. */
export async function listarCatalogoProdutos(): Promise<ProdutoDoCatalogo[]> {
  const sessao = await exigirGestaoAction(...ACESSO.estoque);
  const produtos = await listarProdutos();
  const compras = await ultimasCompras(prisma, sessao.empresaId, produtos.map((p) => p.id));
  return produtos.map((p) => {
    const compra = compras.get(p.id);
    return { ...p, ultimoCusto: compra?.valorUnitario ?? p.custoMedio, ultimaCompra: compra?.dataCompra };
  });
}

export async function registrarMovimento(input: NovoMovimentoInput): Promise<MovimentoEstoque> {
  const sessao = await exigirGestaoEscritaAction(...ACESSO.estoque);
  const parsed = movimentoEstoqueSchema.safeParse(input);
  if (!parsed.success) throw new Error("Dados inválidos.");
  const { produtoId, obraId, tipo, quantidade, saldoEsperado, valorUnitario, observacao } = parsed.data;

  await validarReferenciasEstoque(sessao.empresaId, produtoId, obraId);
  // Projeto não guarda saldo: à mão só se lança o que foi consumido; a sobra volta por "Devolver ao estoque".
  if (tipo !== "entrada" && (await prisma.obra.count({ where: { id: obraId, empresaId: sessao.empresaId, ehDeposito: false } }))) {
    throw new Error("No projeto só se lança entrada. Para tirar, devolva ao estoque pela tela Estoque.");
  }

  // Entrada e saída valem pelo preço da última compra do produto (o que faz o material entrar como gasto do projeto);
  // o valor que veio da tela só vale quando o produto nunca foi comprado nem tem custo médio.
  let valorDoMovimento = valorUnitario;
  if (tipo !== "ajuste") {
    const referencia = await valorDeReferencia(sessao.empresaId, produtoId);
    valorDoMovimento = referencia && referencia.origem !== "sem_valor" ? referencia.valor : valorUnitario;
  }

  try {
    return await registrarMovimentoInterno(sessao.empresaId, {
      produtoId,
      obraId,
      tipo,
      quantidadeInformada: quantidade,
      saldoEsperado,
      valorUnitario: valorDoMovimento,
      origem: "manual",
      lancadoPor: sessao.nome,
      observacao,
    });
  } catch (erro) {
    if (erro instanceof SaldoInsuficienteError || erro instanceof SaldoDivergenteError) throw new Error(erro.message);
    throw erro;
  }
}
