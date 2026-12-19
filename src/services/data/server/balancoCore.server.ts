import "server-only";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { diferenca, totaisDoBalanco } from "@/lib/erp/balanco";
import { balancoSchema } from "@/lib/validacao/estoque";
import type { BalancoDetalhado, GravarBalancoInput, ItemBalanco, ResumoBalanco, StatusBalanco } from "@/types/balanco";
import { listarDepositos, ultimasCompras, type ContextoDeposito } from "./depositoCore.server";
import { registrarMovimentoComTx } from "./estoqueCore.server";
import { ErroDeNegocio } from "./resultado.server";

// Balanço de um depósito: conta, confere e efetiva. Só a diferença é lançada, então o que se moveu depois da contagem
// continua valendo. Recebe sempre o contexto que veio da SESSÃO.

/** O que fica gravado por item; custo e valores só são congelados na efetivação. */
interface ItemGravado {
  produtoId: string;
  sistema: number;
  contado: number | null;
  custo?: number;
}

type Registro = Prisma.BalancoGetPayload<Record<string, never>>;
const itensDe = (r: Registro) => (r.itens as unknown as ItemGravado[]) ?? [];

async function custosDe(empresaId: string, produtoIds: string[]): Promise<Map<string, number>> {
  const [compras, produtos] = await Promise.all([
    ultimasCompras(prisma, empresaId, produtoIds),
    prisma.produto.findMany({ where: { empresaId, id: { in: produtoIds } }, select: { id: true, custoMedio: true } }),
  ]);
  return new Map(produtos.map((p) => [p.id, compras.get(p.id)?.valorUnitario ?? p.custoMedio ?? 0]));
}

function resumir(r: Registro, depositoNome: string, custos: Map<string, number>): ResumoBalanco {
  const t = totaisDoBalanco(itensDe(r).map((i) => ({ sistema: i.sistema, contado: i.contado, custo: i.custo ?? custos.get(i.produtoId) ?? 0 })));
  return {
    id: r.id,
    numero: r.numero,
    depositoId: r.depositoId,
    depositoNome,
    titulo: r.titulo,
    status: r.status as StatusBalanco,
    itens: t.itens,
    contados: t.contados,
    sobra: t.sobra,
    falta: t.falta,
    criadoPorNome: r.criadoPorNome,
    criadoEm: r.criadoEm,
    efetivadoPorNome: r.efetivadoPorNome ?? undefined,
    efetivadoEm: r.efetivadoEm ?? undefined,
    versao: r.atualizadoEm,
  };
}

async function buscar(empresaId: string, id: string): Promise<Registro> {
  const r = await prisma.balanco.findFirst({ where: { id, empresaId } });
  if (!r) throw new ErroDeNegocio("Balanço não encontrado.");
  return r;
}

export async function listarBalancos(empresaId: string): Promise<ResumoBalanco[]> {
  const [registros, depositos] = await Promise.all([
    prisma.balanco.findMany({ where: { empresaId }, orderBy: { numero: "desc" }, take: 200 }),
    listarDepositos(empresaId),
  ]);
  const custos = await custosDe(empresaId, [...new Set(registros.flatMap((r) => itensDe(r).map((i) => i.produtoId)))]);
  const nomes = new Map(depositos.map((d) => [d.id, d.nome]));
  return registros.map((r) => resumir(r, nomes.get(r.depositoId) ?? "Depósito", custos));
}

export async function obterBalanco(empresaId: string, id: string): Promise<BalancoDetalhado> {
  const r = await buscar(empresaId, id);
  const itens = itensDe(r);
  const ids = itens.map((i) => i.produtoId);
  const [produtos, custos, depositos] = await Promise.all([
    prisma.produto.findMany({ where: { empresaId, id: { in: ids } } }),
    custosDe(empresaId, ids),
    listarDepositos(empresaId),
  ]);
  const porId = new Map(produtos.map((p) => [p.id, p]));
  const linhas: ItemBalanco[] = itens.flatMap((i) => {
    const p = porId.get(i.produtoId);
    if (!p) return [];
    return [
      {
        produtoId: p.id,
        nome: p.nome,
        unidade: p.unidade ?? undefined,
        codigoBarras: [p.codigoBarras, ...p.codigosBarrasExtras].filter((c): c is string => !!c),
        marca: p.marca ?? undefined,
        setor: p.setor ?? undefined,
        sistema: i.sistema,
        contado: i.contado,
        custo: i.custo ?? custos.get(p.id) ?? 0,
      },
    ];
  });
  linhas.sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"));
  return { ...resumir(r, depositos.find((d) => d.id === r.depositoId)?.nome ?? "Depósito", custos), linhas };
}

export async function criarBalanco(ctx: ContextoDeposito, depositoId: string, titulo: string): Promise<{ id: string }> {
  const deposito = (await listarDepositos(ctx.empresaId)).find((d) => d.id === depositoId && d.ativo);
  if (!deposito) throw new ErroDeNegocio("Escolha um depósito ativo.");
  const agora = new Date().toISOString();
  for (let tentativa = 0; ; tentativa++) {
    const ultimo = await prisma.balanco.aggregate({ where: { empresaId: ctx.empresaId }, _max: { numero: true } });
    try {
      const r = await prisma.balanco.create({
        data: {
          empresaId: ctx.empresaId,
          numero: (ultimo._max.numero ?? 0) + 1,
          depositoId,
          titulo: titulo.trim().slice(0, 80),
          criadoPorNome: ctx.nome,
          criadoEm: agora,
          atualizadoPorNome: ctx.nome,
          atualizadoEm: agora,
        },
      });
      return { id: r.id };
    } catch (erro) {
      // Dois balanços abertos no mesmo instante disputam o número: tenta o seguinte.
      if (tentativa < 3 && erro instanceof Prisma.PrismaClientKnownRequestError && erro.code === "P2002") continue;
      throw erro;
    }
  }
}

/**
 * Grava o rascunho. O saldo do sistema de cada item é o do momento em que ele foi contado (ou incluído): se a
 * quantidade contada não mudou, o saldo guardado continua. `atualizarSaldos` pega o de agora para todos.
 */
export async function gravarBalanco(ctx: ContextoDeposito, id: string, versao: string, entrada: GravarBalancoInput, atualizarSaldos = false): Promise<BalancoDetalhado> {
  const parsed = balancoSchema.safeParse(entrada);
  if (!parsed.success) throw new ErroDeNegocio(parsed.error.issues[0]?.message ?? "Dados inválidos.");
  const { titulo, itens } = parsed.data;
  const ids = itens.map((i) => i.produtoId);
  if (new Set(ids).size !== ids.length) throw new ErroDeNegocio("Há produto repetido.");

  const r = await buscar(ctx.empresaId, id);
  if (r.status !== "rascunho") throw new ErroDeNegocio("Este balanço já foi efetivado ou cancelado.");
  const [doBanco, saldos] = await Promise.all([
    prisma.produto.count({ where: { empresaId: ctx.empresaId, id: { in: ids } } }),
    prisma.saldoEstoque.findMany({ where: { empresaId: ctx.empresaId, obraId: r.depositoId, produtoId: { in: ids } } }),
  ]);
  if (doBanco !== ids.length) throw new ErroDeNegocio("Há produto que não existe mais no cadastro.");
  const agoraNoDeposito = new Map(saldos.map((s) => [s.produtoId, s.quantidade]));
  const guardados = new Map(itensDe(r).map((i) => [i.produtoId, i]));
  const novos: ItemGravado[] = itens.map((i) => {
    const antes = guardados.get(i.produtoId);
    const manter = !atualizarSaldos && antes !== undefined && antes.contado === i.contado;
    return { produtoId: i.produtoId, contado: i.contado, sistema: manter ? antes.sistema : (agoraNoDeposito.get(i.produtoId) ?? 0) };
  });

  const { count } = await prisma.balanco.updateMany({
    where: { id, empresaId: ctx.empresaId, status: "rascunho", atualizadoEm: versao },
    data: { titulo, itens: novos as unknown as Prisma.InputJsonValue, atualizadoPorNome: ctx.nome, atualizadoEm: new Date().toISOString() },
  });
  if (count === 0) throw new ErroDeNegocio("Este balanço foi alterado em outro lugar. Abra de novo.");
  return obterBalanco(ctx.empresaId, id);
}

/** Lança a diferença de cada item contado no estoque do depósito. Ou lança tudo, ou nada. */
export async function efetivarBalanco(ctx: ContextoDeposito, id: string, versao: string): Promise<BalancoDetalhado> {
  const r = await buscar(ctx.empresaId, id);
  if (r.status !== "rascunho") throw new ErroDeNegocio("Este balanço já foi efetivado ou cancelado.");
  const itens = itensDe(r);
  if (!itens.some((i) => i.contado !== null)) throw new ErroDeNegocio("Conte pelo menos um produto antes de efetivar.");
  const custos = await custosDe(ctx.empresaId, itens.map((i) => i.produtoId));
  const agora = new Date().toISOString();
  const congelados = itens.map((i) => ({ ...i, custo: custos.get(i.produtoId) ?? 0 }));

  await prisma.$transaction(
    async (tx) => {
      const { count } = await tx.balanco.updateMany({
        where: { id, empresaId: ctx.empresaId, status: "rascunho", atualizadoEm: versao },
        data: { status: "efetivado", itens: congelados as unknown as Prisma.InputJsonValue, efetivadoPorNome: ctx.nome, efetivadoEm: agora, atualizadoPorNome: ctx.nome, atualizadoEm: agora },
      });
      if (count === 0) throw new ErroDeNegocio("Este balanço foi alterado em outro lugar. Abra de novo.");
      for (const item of congelados) {
        const d = diferenca(item);
        if (!d) continue;
        const saldo = await tx.saldoEstoque.findUnique({ where: { produtoId_obraId: { produtoId: item.produtoId, obraId: r.depositoId } } });
        if (d < 0 && (saldo?.quantidade ?? 0) < -d) {
          const p = await tx.produto.findFirst({ where: { id: item.produtoId, empresaId: ctx.empresaId }, select: { nome: true } });
          throw new ErroDeNegocio(`O saldo de ${p?.nome ?? "um produto"} mudou depois da contagem. Conte de novo ou atualize os saldos.`);
        }
        await registrarMovimentoComTx(tx, ctx.empresaId, {
          produtoId: item.produtoId,
          obraId: r.depositoId,
          tipo: d > 0 ? "entrada" : "saida",
          quantidadeInformada: Math.abs(d),
          valorUnitario: item.custo || undefined,
          // "balanco" não mexe no custo médio: acerto de contagem não é compra.
          origem: "balanco",
          lancadoPor: ctx.nome,
          observacao: `Balanço nº ${r.numero}${r.titulo ? ` · ${r.titulo}` : ""}`,
        });
      }
    },
    { timeout: 60_000, maxWait: 10_000 },
  );
  return obterBalanco(ctx.empresaId, id);
}

export async function cancelarBalanco(ctx: ContextoDeposito, id: string, versao: string): Promise<void> {
  const { count } = await prisma.balanco.updateMany({
    where: { id, empresaId: ctx.empresaId, status: "rascunho", atualizadoEm: versao },
    data: { status: "cancelado", atualizadoPorNome: ctx.nome, atualizadoEm: new Date().toISOString() },
  });
  if (count === 0) throw new ErroDeNegocio("Este balanço mudou ou já foi encerrado. Abra de novo.");
}
