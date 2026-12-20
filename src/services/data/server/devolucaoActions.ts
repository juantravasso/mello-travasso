"use server";

import { exigirGestaoAction, exigirGestaoEscritaAction } from "@/lib/auth/dal";
import { ACESSO } from "@/lib/auth/modulos";
import type { ResultadoAction } from "@/types";
import type { DevolucaoDetalhe, DevolucaoResumo } from "@/types/devolucao";
import * as core from "./devolucaoCore.server";
import { executar } from "./resultado.server";

// Devoluções de compra: a regra está em devolucaoCore.server.ts; aqui só se confere quem chama.

const ler = async () => {
  const s = await exigirGestaoAction(...ACESSO.contasPagarLer);
  return { empresaId: s.empresaId, nome: s.nome };
};
const escrever = async () => {
  const s = await exigirGestaoEscritaAction(...ACESSO.captura);
  return { empresaId: s.empresaId, nome: s.nome };
};

export async function listarDevolucoes(): Promise<ResultadoAction<DevolucaoResumo[]>> {
  return executar(async () => core.listarDevolucoes(await ler()));
}

export async function obterDevolucao(id: string): Promise<ResultadoAction<DevolucaoDetalhe>> {
  return executar(async () => core.obterDevolucao(await ler(), id));
}

export async function criarDevolucao(compraId: string): Promise<ResultadoAction<{ id: string }>> {
  return executar(async () => core.criarDevolucao(await escrever(), compraId));
}

export async function salvarDevolucao(id: string, entrada: unknown): Promise<ResultadoAction<DevolucaoDetalhe>> {
  return executar(async () => core.salvarDevolucao(await escrever(), id, entrada));
}

export async function cancelarDevolucao(id: string): Promise<ResultadoAction<DevolucaoDetalhe>> {
  return executar(async () => core.cancelarDevolucao(await escrever(), id));
}

export async function efetivarDevolucao(entrada: unknown): Promise<ResultadoAction<DevolucaoDetalhe>> {
  return executar(async () => core.efetivarDevolucao(await escrever(), entrada));
}

export async function registrarNfeDevolucao(id: string, chave: string): Promise<ResultadoAction<DevolucaoDetalhe>> {
  return executar(async () => core.registrarNfeDevolucao(await escrever(), id, chave));
}
