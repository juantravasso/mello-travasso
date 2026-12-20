"use server";

import { exigirGestaoAction, exigirGestaoEscritaAction } from "@/lib/auth/dal";
import type { ResultadoAction } from "@/types";
import type { NotaResumo, OpcoesDaNota } from "@/types/notaServico";
import * as core from "./notaServicoCore.server";
import { executar } from "./resultado.server";

// Notas de serviço: a regra está em notaServicoCore.server.ts; aqui só se confere quem chama.

const ler = () => exigirGestaoAction("notas_fiscais");
const escrever = async () => {
  const s = await exigirGestaoEscritaAction("notas_fiscais");
  return { empresaId: s.empresaId, nome: s.nome };
};

export async function listarNotas(): Promise<ResultadoAction<NotaResumo[]>> {
  return executar(async () => core.listarNotas((await ler()).empresaId));
}

export async function opcoesDaNota(orcamentoId?: string): Promise<ResultadoAction<OpcoesDaNota>> {
  return executar(async () => core.opcoesDaNota((await ler()).empresaId, orcamentoId));
}

export async function emitirNota(entrada: unknown): Promise<ResultadoAction<NotaResumo>> {
  return executar(async () => core.emitirNota(await escrever(), entrada));
}

export async function atualizarNota(id: string): Promise<ResultadoAction<NotaResumo>> {
  return executar(async () => core.atualizarNota(await escrever(), id));
}

export async function cancelarNota(id: string, justificativa: string): Promise<ResultadoAction<NotaResumo>> {
  return executar(async () => core.cancelarNota(await escrever(), id, justificativa));
}
