"use server";

import { prisma } from "@/lib/prisma";
import { garantirDeposito } from "./depositoCore.server";
import { exigirGestaoEscritaAction, exigirGestaoAction } from "@/lib/auth/dal";
import { ACESSO } from "@/lib/auth/modulos";
import { novaObraSchema, atualizarObraSchema } from "@/lib/validacao/obras";
import type { NovaObraInput, Obra } from "@/types";
import { comCentavos, deCentavosOpcional } from "@/lib/centavos";

function paraObra(registro: {
  id: string;
  nome: string;
  cliente: string;
  endereco: string | null;
  status: string;
  dataInicio: string;
  dataFim: string | null;
  orcamentoPrevistoCentavos: bigint | null;
  observacoes: string | null;
  ehDeposito: boolean;
  depositoPadrao: boolean;
  depositoInativo: boolean;
  criadoEm: string;
  atualizadoEm: string;
}): Obra {
  return {
    id: registro.id,
    nome: registro.nome,
    cliente: registro.cliente,
    endereco: registro.endereco ?? undefined,
    status: registro.status as Obra["status"],
    dataInicio: registro.dataInicio,
    dataFim: registro.dataFim ?? undefined,
    orcamentoPrevisto: deCentavosOpcional(registro.orcamentoPrevistoCentavos),
    observacoes: registro.observacoes ?? undefined,
    ehDeposito: registro.ehDeposito || undefined,
    depositoPadrao: registro.depositoPadrao || undefined,
    depositoInativo: registro.depositoInativo || undefined,
    criadoEm: registro.criadoEm,
    atualizadoEm: registro.atualizadoEm,
  };
}

export async function listarObras(): Promise<Obra[]> {
  const sessao = await exigirGestaoAction(...ACESSO.obrasLer);
  // Toda empresa tem o seu Depósito; as criadas depois da migração ganham o dela na primeira listagem.
  await garantirDeposito(sessao.empresaId);
  const registros = await prisma.obra.findMany({
    where: { empresaId: sessao.empresaId },
    orderBy: { criadoEm: "desc" },
  });
  return registros.map(paraObra);
}

export async function obterObraPorId(id: string): Promise<Obra | null> {
  const sessao = await exigirGestaoAction(...ACESSO.obrasLer);
  const registro = await prisma.obra.findFirst({ where: { id, empresaId: sessao.empresaId } });
  return registro ? paraObra(registro) : null;
}

export async function criarObra(input: NovaObraInput): Promise<Obra> {
  const sessao = await exigirGestaoEscritaAction(...ACESSO.obrasEscrever);
  const parsed = novaObraSchema.safeParse(input);
  if (!parsed.success) throw new Error("Dados inválidos.");

  const agora = new Date().toISOString();
  const registro = await prisma.obra.create({
    data: { ...comCentavos(parsed.data, "orcamentoPrevisto"), empresaId: sessao.empresaId, criadoEm: agora, atualizadoEm: agora },
  });
  return paraObra(registro);
}

export async function atualizarObra(id: string, input: Partial<NovaObraInput>): Promise<Obra> {
  const sessao = await exigirGestaoEscritaAction(...ACESSO.obrasEscrever);
  const parsed = atualizarObraSchema.safeParse(input);
  if (!parsed.success) throw new Error("Dados inválidos.");

  // updateMany (não update) com empresaId no where: mesmo que o schema já
  // rejeite um "empresaId" forjado no corpo, o where também escopa a
  // operação — segunda barreira contra IDOR/reatribuição entre empresas.
  const resultado = await prisma.obra.updateMany({
    // O Depósito não é projeto: nome, orçamento e status dele não se editam.
    where: { id, empresaId: sessao.empresaId, ehDeposito: false },
    data: { ...comCentavos(parsed.data, "orcamentoPrevisto"), atualizadoEm: new Date().toISOString() },
  });
  if (resultado.count === 0) throw new Error("Projeto não encontrado.");

  const registro = await prisma.obra.findFirstOrThrow({ where: { id, empresaId: sessao.empresaId } });
  return paraObra(registro);
}
