"use server";

import { exigirGestaoEscritaAction } from "@/lib/auth/dal";
import { ACESSO } from "@/lib/auth/modulos";
import type { ResultadoAction } from "@/types";
import type { NotasRecebidas } from "@/types/notaRecebida";
import * as core from "./notasRecebidasCore.server";
import { executar } from "./resultado.server";

// Mesma permissão de lançar compra: quem não lança não precisa ver o que os fornecedores emitiram.
const sessao = () => exigirGestaoEscritaAction(...ACESSO.captura);

export async function listarRecebidas(): Promise<ResultadoAction<NotasRecebidas>> {
  return executar(async () => core.listarRecebidas((await sessao()).empresaId));
}

export async function darCiencia(chave: string): Promise<ResultadoAction<null>> {
  return executar(async () => core.darCiencia((await sessao()).empresaId, chave));
}

export async function xmlDaRecebida(chave: string): Promise<ResultadoAction<string>> {
  return executar(async () => core.xmlDaRecebida((await sessao()).empresaId, chave));
}
