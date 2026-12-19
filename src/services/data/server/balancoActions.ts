"use server";

import { exigirGestaoAction, exigirGestaoEscritaAction } from "@/lib/auth/dal";
import { ACESSO } from "@/lib/auth/modulos";
import type { BalancoDetalhado, GravarBalancoInput, ResumoBalanco } from "@/types/balanco";
import type { ResultadoAction } from "@/types";
import * as core from "./balancoCore.server";
import { executar } from "./resultado.server";

// Contar e efetivar exigem o módulo Estoque; a regra está em balancoCore.server.ts.

const ler = async () => (await exigirGestaoAction(...ACESSO.estoque)).empresaId;
const escrever = async () => {
  const s = await exigirGestaoEscritaAction(...ACESSO.estoque);
  return { empresaId: s.empresaId, nome: s.nome };
};

export async function listarBalancos(): Promise<ResultadoAction<ResumoBalanco[]>> {
  return executar(async () => core.listarBalancos(await ler()));
}

export async function obterBalanco(id: string): Promise<ResultadoAction<BalancoDetalhado>> {
  return executar(async () => core.obterBalanco(await ler(), id));
}

export async function criarBalanco(depositoId: string, titulo: string): Promise<ResultadoAction<{ id: string }>> {
  return executar(async () => core.criarBalanco(await escrever(), depositoId, titulo));
}

export async function gravarBalanco(id: string, versao: string, dados: GravarBalancoInput, atualizarSaldos?: boolean): Promise<ResultadoAction<BalancoDetalhado>> {
  return executar(async () => core.gravarBalanco(await escrever(), id, versao, dados, atualizarSaldos));
}

export async function efetivarBalanco(id: string, versao: string): Promise<ResultadoAction<BalancoDetalhado>> {
  return executar(async () => core.efetivarBalanco(await escrever(), id, versao));
}

export async function cancelarBalanco(id: string, versao: string): Promise<ResultadoAction<null>> {
  return executar(async () => {
    await core.cancelarBalanco(await escrever(), id, versao);
    return null;
  });
}
