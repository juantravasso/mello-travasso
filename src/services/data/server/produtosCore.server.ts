import "server-only";
import { prisma } from "@/lib/prisma";
import { paraCentavosOpcional } from "@/lib/centavos";
import { novoProdutoSchema } from "@/lib/validacao/estoque";
import type { NovoProdutoInput, Produto } from "@/types";
import { paraProduto } from "./estoqueCore.server";
import { ErroDeNegocio } from "./resultado.server";

// Cadastro de produtos sem sessão: a tela de Estoque e o assistente do WhatsApp passam a empresa. Custo médio e saldo não passam por aqui.

/** Valida e converte para as colunas. Um código de barras identifica um só produto (é o que liga a nota a ele). */
export async function validarProduto(empresaId: string, input: NovoProdutoInput, idAtual?: string) {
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

export async function criarProdutoDaEmpresa(empresaId: string, input: NovoProdutoInput): Promise<Produto> {
  const dados = await validarProduto(empresaId, input);
  const agora = new Date().toISOString();
  return paraProduto(await prisma.produto.create({ data: { ...dados, empresaId, criadoEm: agora, atualizadoEm: agora } }));
}

/** Substitui o cadastro inteiro (campo vazio fica vazio). */
export async function atualizarProdutoDaEmpresa(empresaId: string, id: string, input: NovoProdutoInput): Promise<Produto> {
  const dados = await validarProduto(empresaId, input, id);
  const { count } = await prisma.produto.updateMany({ where: { id, empresaId }, data: { ...dados, atualizadoEm: new Date().toISOString() } });
  if (count === 0) throw new ErroDeNegocio("Produto não encontrado.");
  return paraProduto(await prisma.produto.findFirstOrThrow({ where: { id, empresaId } }));
}
