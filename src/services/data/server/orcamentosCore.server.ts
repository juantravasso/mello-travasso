import "server-only";
import { randomUUID } from "node:crypto";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { FUSO_PADRAO } from "@/lib/calendario/config";
import { deCentavos, paraCentavos } from "@/lib/centavos";
import { totaisDoOrcamento } from "@/lib/erp/orcamento";
import { normalizarDescricao } from "@/lib/normalizarTexto";
import { aprovacaoSchema, orcamentoSchema, respostaSchema } from "@/lib/validacao/orcamento";
import type { LinhaOrcamento, OpcoesOrcamento, OrcamentoDetalhado, ResumoOrcamento, StatusOrcamento } from "@/types/orcamento";
import { ErroDeNegocio } from "./resultado.server";

// Orçamento de serviço: rascunho -> enviado -> aprovado | recusado (ou cancelado). Aprovar cria (ou usa) o projeto e
// lança as parcelas a receber, tudo numa transação. Recebe o contexto da SESSÃO; os totais são sempre recalculados.

export interface ContextoOrcamento {
  empresaId: string;
  nome: string;
  usuarioId?: string;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const EDITAVEIS = ["rascunho", "enviado"];

const lerItens = (json: Prisma.JsonValue) => (Array.isArray(json) ? (json as unknown as LinhaOrcamento[]) : []);
const nomeDoCliente = (c: { razaoSocial: string; nomeFantasia: string | null }) => c.nomeFantasia || c.razaoSocial;
const enderecoDe = (e: { logradouro: string | null; numero: string | null; bairro: string | null; cidade: string | null; estado: string | null }) =>
  [[e.logradouro, e.numero].filter(Boolean).join(", "), e.bairro, [e.cidade, e.estado].filter(Boolean).join("/")].filter(Boolean).join(" · ") || undefined;

const COM_CLIENTE = { cliente: { select: { razaoSocial: true, nomeFantasia: true, telefone: true, documento: true } } } as const;
type Linha = Prisma.OrcamentoGetPayload<{ include: typeof COM_CLIENTE }>;

function resumo(o: Linha): ResumoOrcamento {
  return {
    id: o.id,
    numero: o.numero,
    status: o.status as StatusOrcamento,
    clienteId: o.clienteId,
    clienteNome: nomeDoCliente(o.cliente),
    titulo: o.titulo,
    data: o.data,
    validadeAte: o.validadeAte,
    total: deCentavos(o.totalCentavos),
    obraId: o.obraId ?? undefined,
    versao: o.atualizadoEm,
  };
}

async function achar(empresaId: string, id: string) {
  const o = UUID.test(id) ? await prisma.orcamento.findFirst({ where: { id, empresaId }, include: COM_CLIENTE }) : null;
  if (!o) throw new ErroDeNegocio("Orçamento não encontrado.");
  return o;
}

export async function listarOrcamentos(ctx: ContextoOrcamento): Promise<ResumoOrcamento[]> {
  const linhas = await prisma.orcamento.findMany({ where: { empresaId: ctx.empresaId }, orderBy: { numero: "desc" }, take: 500, include: COM_CLIENTE });
  return linhas.map(resumo);
}

export async function obterOrcamento(ctx: ContextoOrcamento, id: string): Promise<OrcamentoDetalhado> {
  const o = await achar(ctx.empresaId, id);
  const [empresa, obra] = await Promise.all([
    prisma.empresa.findUniqueOrThrow({ where: { id: ctx.empresaId } }),
    o.obraId ? prisma.obra.findFirst({ where: { id: o.obraId, empresaId: ctx.empresaId }, select: { nome: true } }) : null,
  ]);
  return {
    ...resumo(o),
    endereco: o.endereco ?? undefined,
    itens: lerItens(o.itens),
    desconto: deCentavos(o.descontoCentavos),
    condicoes: o.condicoes ?? undefined,
    prazo: o.prazo ?? undefined,
    observacao: o.observacao ?? undefined,
    motivoRecusa: o.motivoRecusa ?? undefined,
    clienteTelefone: o.cliente.telefone ?? undefined,
    clienteDocumento: o.cliente.documento,
    projetoNome: obra?.nome,
    criadoPorNome: o.criadoPorNome,
    respondidoPorNome: o.respondidoPorNome ?? undefined,
    respondidoEm: o.respondidoEm ?? undefined,
    empresa: {
      nome: empresa.nomeFantasia || empresa.razaoSocial,
      documento: empresa.documento,
      telefone: empresa.telefone ?? undefined,
      email: empresa.emailContato ?? undefined,
      endereco: enderecoDe(empresa),
    },
  };
}

export async function opcoesDoOrcamento(ctx: ContextoOrcamento): Promise<OpcoesOrcamento> {
  const where = { empresaId: ctx.empresaId };
  const [clientes, servicos, produtos, projetos] = await Promise.all([
    prisma.cliente.findMany({ where, orderBy: { razaoSocial: "asc" } }),
    prisma.servicoCatalogo.findMany({ where, orderBy: { nome: "asc" } }),
    prisma.produto.findMany({ where: { ...where, ativo: true }, orderBy: { nome: "asc" }, select: { id: true, nome: true, unidade: true, precoVendaCentavos: true } }),
    prisma.obra.findMany({ where: { ...where, ehDeposito: false, status: { not: "concluida" } }, orderBy: { nome: "asc" }, select: { id: true, nome: true } }),
  ]);
  return {
    clientes: clientes.map((c) => ({ id: c.id, nome: nomeDoCliente(c), endereco: enderecoDe(c) })),
    servicos: servicos.map((s) => ({ nome: s.nome, unidade: s.unidade ?? undefined, preco: deCentavos(s.precoCentavos) })),
    produtos: produtos.map((p) => ({ id: p.id, nome: p.nome, unidade: p.unidade ?? undefined, preco: p.precoVendaCentavos != null ? deCentavos(p.precoVendaCentavos) : undefined })),
    projetos,
  };
}

/** Os serviços escritos vão formando o catálogo, com o último preço usado. */
async function lembrarServicos(tx: Prisma.TransactionClient, empresaId: string, itens: LinhaOrcamento[]) {
  const agora = new Date().toISOString();
  const porChave = new Map(itens.filter((i) => i.tipo === "servico").map((i) => [normalizarDescricao(i.descricao), i]));
  for (const [chave, i] of porChave) {
    const dados = { nome: i.descricao, unidade: i.unidade || null, precoCentavos: paraCentavos(i.valorUnitario), atualizadoEm: agora };
    await tx.servicoCatalogo.upsert({ where: { empresaId_chave: { empresaId, chave } }, create: { empresaId, chave, ...dados }, update: dados });
  }
}

export async function salvarOrcamento(ctx: ContextoOrcamento, entrada: unknown, id?: string, versao?: string): Promise<{ id: string }> {
  const parsed = orcamentoSchema.safeParse(entrada);
  if (!parsed.success) throw new ErroDeNegocio(parsed.error.issues[0]?.message ?? "Dados inválidos.");
  const d = parsed.data;
  if (d.validadeAte < d.data) throw new ErroDeNegocio("A validade não pode ser antes da data do orçamento.");
  const cliente = await prisma.cliente.findFirst({ where: { id: d.clienteId, empresaId: ctx.empresaId }, select: { id: true } });
  if (!cliente) throw new ErroDeNegocio("Cliente não encontrado.");
  const idsProduto = [...new Set(d.itens.flatMap((i) => (i.produtoId ? [i.produtoId] : [])))];
  if (idsProduto.length && (await prisma.produto.count({ where: { id: { in: idsProduto }, empresaId: ctx.empresaId } })) !== idsProduto.length) {
    throw new ErroDeNegocio("Produto não encontrado.");
  }
  const totais = totaisDoOrcamento(d.itens, d.desconto);
  if (totais.total <= 0) throw new ErroDeNegocio("O total precisa ser maior que zero.");

  const agora = new Date().toISOString();
  const campos = {
    clienteId: d.clienteId,
    data: d.data,
    validadeAte: d.validadeAte,
    titulo: d.titulo,
    endereco: d.endereco || null,
    itens: d.itens as unknown as Prisma.InputJsonValue,
    descontoCentavos: paraCentavos(d.desconto),
    totalCentavos: paraCentavos(totais.total),
    condicoes: d.condicoes || null,
    prazo: d.prazo || null,
    observacao: d.observacao || null,
    atualizadoEm: agora,
  };

  for (let tentativa = 0; ; tentativa++) {
    try {
      return await prisma.$transaction(
        async (tx) => {
          let orcamentoId = id;
          if (id) {
            await achar(ctx.empresaId, id);
            const r = await tx.orcamento.updateMany({ where: { id, empresaId: ctx.empresaId, status: { in: EDITAVEIS }, atualizadoEm: versao ?? "" }, data: campos });
            if (r.count === 0) throw new ErroDeNegocio("Este orçamento mudou ou já foi respondido. Atualize a página.");
          } else {
            const ultimo = await tx.orcamento.aggregate({ where: { empresaId: ctx.empresaId }, _max: { numero: true } });
            const novo = await tx.orcamento.create({
              data: { ...campos, empresaId: ctx.empresaId, numero: (ultimo._max.numero ?? 0) + 1, criadoPorId: ctx.usuarioId, criadoPorNome: ctx.nome, criadoEm: agora },
              select: { id: true },
            });
            orcamentoId = novo.id;
          }
          await lembrarServicos(tx, ctx.empresaId, d.itens);
          return { id: orcamentoId! };
        },
        { timeout: 30_000, maxWait: 10_000 },
      );
    } catch (erro) {
      // Dois orçamentos novos ao mesmo tempo disputam o número: tenta de novo.
      if (!id && tentativa < 3 && erro instanceof Prisma.PrismaClientKnownRequestError && erro.code === "P2002") continue;
      throw erro;
    }
  }
}

/** Marca enviado, recusado, cancelado ou reabre um recusado. */
export async function responderOrcamento(ctx: ContextoOrcamento, id: string, status: unknown, motivo?: string): Promise<OrcamentoDetalhado> {
  const novo = respostaSchema.safeParse(status);
  if (!novo.success) throw new ErroDeNegocio("Situação inválida.");
  const atual = await achar(ctx.empresaId, id);
  const de: Record<typeof novo.data, string[]> = { enviado: ["rascunho"], recusado: EDITAVEIS, cancelado: [...EDITAVEIS, "recusado"], rascunho: ["recusado"] };
  if (atual.status === novo.data) return obterOrcamento(ctx, id);
  if (!de[novo.data].includes(atual.status)) throw new ErroDeNegocio("Não dá para fazer isso na situação atual do orçamento.");
  const agora = new Date().toISOString();
  const respondeu = novo.data === "recusado" || novo.data === "cancelado";
  const r = await prisma.orcamento.updateMany({
    where: { id, empresaId: ctx.empresaId, status: atual.status },
    data: {
      status: novo.data,
      motivoRecusa: novo.data === "recusado" ? (motivo?.trim().slice(0, 300) || null) : null,
      respondidoPorNome: respondeu ? ctx.nome : null,
      respondidoEm: respondeu ? agora : null,
      atualizadoEm: agora,
    },
  });
  if (r.count === 0) throw new ErroDeNegocio("Este orçamento mudou. Atualize a página.");
  return obterOrcamento(ctx, id);
}

export async function aprovarOrcamento(ctx: ContextoOrcamento, id: string, entrada: unknown): Promise<OrcamentoDetalhado> {
  const parsed = aprovacaoSchema.safeParse(entrada);
  if (!parsed.success) throw new ErroDeNegocio(parsed.error.issues[0]?.message ?? "Dados inválidos.");
  const { projeto, parcelas } = parsed.data;
  const o = await achar(ctx.empresaId, id);
  if (!EDITAVEIS.includes(o.status)) throw new ErroDeNegocio("Este orçamento já foi respondido.");
  if (parcelas.reduce((s, p) => s + Number(paraCentavos(p.valor)), 0) !== Number(o.totalCentavos)) {
    throw new ErroDeNegocio("A soma das parcelas é diferente do total do orçamento.");
  }

  const agora = new Date().toISOString();
  const hoje = new Date().toLocaleDateString("en-CA", { timeZone: FUSO_PADRAO });
  const cliente = nomeDoCliente(o.cliente);
  await prisma.$transaction(
    async (tx) => {
      // Marca primeiro: duas aprovações juntas não podem lançar as parcelas duas vezes.
      const marcada = await tx.orcamento.updateMany({
        where: { id, empresaId: ctx.empresaId, status: o.status, atualizadoEm: o.atualizadoEm },
        data: { status: "aprovado", respondidoPorNome: ctx.nome, respondidoEm: agora, atualizadoEm: agora },
      });
      if (marcada.count === 0) throw new ErroDeNegocio("Este orçamento mudou. Atualize a página.");

      let obraId: string;
      if ("obraId" in projeto) {
        const obra = await tx.obra.findFirst({ where: { id: projeto.obraId, empresaId: ctx.empresaId, ehDeposito: false } });
        if (!obra) throw new ErroDeNegocio("Projeto não encontrado.");
        obraId = obra.id;
        // Um aditivo soma ao que já estava previsto no projeto.
        await tx.obra.update({ where: { id: obraId }, data: { orcamentoPrevistoCentavos: Number(obra.orcamentoPrevistoCentavos ?? 0) + Number(o.totalCentavos), atualizadoEm: agora } });
      } else {
        const obra = await tx.obra.create({
          data: {
            empresaId: ctx.empresaId,
            nome: projeto.nome,
            cliente,
            endereco: o.endereco,
            status: "em_andamento",
            dataInicio: hoje,
            orcamentoPrevistoCentavos: o.totalCentavos,
            criadoEm: agora,
            atualizadoEm: agora,
          },
          select: { id: true },
        });
        obraId = obra.id;
      }

      const parcelamentoId = parcelas.length > 1 ? randomUUID() : null;
      for (const [i, p] of parcelas.entries()) {
        await tx.contaFinanceira.create({
          data: {
            empresaId: ctx.empresaId,
            tipo: "receber",
            obraId,
            valorCentavos: paraCentavos(p.valor),
            dataLancamento: hoje,
            dataVencimento: p.dataVencimento,
            status: "em_aberto",
            favorecidoOuCliente: cliente,
            descricao: `Orçamento nº ${o.numero} · ${o.titulo}${parcelas.length > 1 ? ` (parcela ${i + 1}/${parcelas.length})` : ""}`,
            categoria: "servicos",
            comprovanteUrl: "",
            parcelamentoId,
            parcelaNumero: parcelamentoId ? i + 1 : null,
            parcelaTotal: parcelamentoId ? parcelas.length : null,
            historico: [{ id: randomUUID(), tipo: "criacao", usuario: ctx.nome, data: agora }],
            criadoEm: agora,
            atualizadoEm: agora,
          },
        });
      }
      await tx.orcamento.update({ where: { id }, data: { obraId } });
    },
    { timeout: 60_000, maxWait: 10_000 },
  );
  return obterOrcamento(ctx, id);
}
