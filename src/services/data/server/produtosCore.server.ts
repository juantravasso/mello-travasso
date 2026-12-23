import "server-only";
import { prisma } from "@/lib/prisma";
import { paraCentavosOpcional } from "@/lib/centavos";
import { normalizarBusca } from "@/lib/rede/texto";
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

/**
 * Junta um cadastro repetido (`repetidoId`) no certo (`certoId`): saldos, movimentos, compras, conversões lembradas e
 * códigos de barras passam para o certo; o repetido fica desativado e zerado, com outro nome (nada é apagado).
 */
export async function unificarProdutosDaEmpresa(empresaId: string, certoId: string, repetidoId: string): Promise<{ nome: string; saldo: number }> {
  if (certoId === repetidoId) throw new ErroDeNegocio("São o mesmo produto.");
  return prisma.$transaction(
    async (tx) => {
      // Trava os dois na mesma ordem: uma compra ou outra unificação ao mesmo tempo espera.
      await tx.$queryRaw`SELECT "id" FROM "Produto" WHERE "id" IN (${certoId}, ${repetidoId}) AND "empresaId" = ${empresaId} ORDER BY "id" FOR UPDATE`;
      const produtos = await tx.produto.findMany({ where: { empresaId, id: { in: [certoId, repetidoId] } }, include: { saldos: true } });
      const certo = produtos.find((p) => p.id === certoId);
      const repetido = produtos.find((p) => p.id === repetidoId);
      if (!certo || !repetido) throw new ErroDeNegocio("Produto não encontrado.");
      if (!certo.ativo || !repetido.ativo) throw new ErroDeNegocio("Os dois produtos precisam estar ativos.");
      if (certo.unidade && repetido.unidade && normalizarBusca(certo.unidade) !== normalizarBusca(repetido.unidade)) {
        throw new ErroDeNegocio(`As unidades são diferentes ("${certo.unidade}" e "${repetido.unidade}"): as quantidades não podem ser somadas. Acerte a unidade de um deles antes.`);
      }
      const balancos = await tx.balanco.findMany({ where: { empresaId, status: "rascunho" }, select: { numero: true, itens: true } });
      const emContagem = balancos.find((b) => [certoId, repetidoId].some((id) => JSON.stringify(b.itens).includes(id)));
      if (emContagem) throw new ErroDeNegocio(`Um deles está no balanço nº ${emContagem.numero}, ainda aberto. Conclua ou cancele o balanço antes.`);

      const agora = new Date().toISOString();
      const soma = (p: typeof certo) => p.saldos.reduce((s, x) => s + x.quantidade, 0);
      const [qCerto, qRepetido] = [Math.max(0, soma(certo)), Math.max(0, soma(repetido))];
      for (const s of repetido.saldos) {
        if (s.quantidade === 0) continue;
        await tx.saldoEstoque.upsert({
          where: { produtoId_obraId: { produtoId: certoId, obraId: s.obraId } },
          create: { empresaId, produtoId: certoId, obraId: s.obraId, quantidade: s.quantidade, atualizadoEm: agora },
          update: { quantidade: { increment: s.quantidade }, atualizadoEm: agora },
        });
        await tx.saldoEstoque.update({ where: { id: s.id }, data: { quantidade: 0, atualizadoEm: agora } });
      }
      await tx.movimentoEstoque.updateMany({ where: { empresaId, produtoId: repetidoId }, data: { produtoId: certoId } });
      await tx.itemProduto.updateMany({ where: { produtoId: repetidoId }, data: { produtoId: certoId } });
      await tx.compraItem.updateMany({ where: { produtoId: repetidoId, compra: { empresaId } }, data: { produtoId: certoId } });
      await tx.vinculoProduto.updateMany({ where: { empresaId, produtoId: repetidoId }, data: { produtoId: certoId, atualizadoEm: agora } });

      // Custo médio ponderado pelo saldo; sem saldo, vale o que existir.
      const custo =
        certo.custoMedio !== null && repetido.custoMedio !== null && qCerto + qRepetido > 0
          ? (certo.custoMedio * qCerto + repetido.custoMedio * qRepetido) / (qCerto + qRepetido)
          : (certo.custoMedio ?? repetido.custoMedio);
      const codigos = [...new Set([certo.codigoBarras, ...certo.codigosBarrasExtras, repetido.codigoBarras, ...repetido.codigosBarrasExtras].filter((c): c is string => !!c))];
      // O repetido solta os códigos primeiro: são únicos por empresa.
      await tx.produto.update({
        where: { id: repetidoId },
        data: { ativo: false, nome: `${repetido.nome.slice(0, 140)} (unificado)`, codigoBarras: null, codigosBarrasExtras: [], observacao: `Unificado em "${certo.nome}". ${repetido.observacao ?? ""}`.trim().slice(0, 1000), atualizadoEm: agora },
      });
      await tx.produto.update({
        where: { id: certoId },
        data: { custoMedio: custo, unidade: certo.unidade ?? repetido.unidade, codigoBarras: codigos[0] ?? null, codigosBarrasExtras: codigos.slice(1), atualizadoEm: agora },
      });
      return { nome: certo.nome, saldo: soma(certo) + soma(repetido) };
    },
    { timeout: 20_000 },
  );
}
