"use server";

import { z } from "zod";
import { exigirGestaoAction } from "@/lib/auth/dal";
import type { ResultadoAction } from "@/types";
import type { FluxoDeCaixa, PainelFinanceiro, ProjetoRentavel, ResultadoDoPeriodo } from "@/types/financeiro";
import * as core from "./financeiroCore.server";
import { ErroDeNegocio, executar } from "./resultado.server";

// Financeiro: a regra está em financeiroCore.server.ts; aqui se confere quem chama e o período pedido.

const empresa = async () => (await exigirGestaoAction("financeiro")).empresaId;
const hojeNoBrasil = () => new Date().toLocaleDateString("sv-SE", { timeZone: "America/Sao_Paulo" });
const dia = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

function periodo(de: unknown, ate: unknown) {
  const r = z.tuple([dia, dia]).safeParse([de, ate]);
  if (!r.success || r.data[0] > r.data[1]) throw new ErroDeNegocio("Escolha um período válido.");
  if (Date.parse(r.data[1]) - Date.parse(r.data[0]) > 1100 * 86_400_000) throw new ErroDeNegocio("Escolha no máximo 3 anos.");
  return r.data;
}

export async function obterPainelFinanceiro(): Promise<ResultadoAction<PainelFinanceiro>> {
  return executar(async () => core.painelFinanceiro(await empresa(), hojeNoBrasil()));
}

export async function obterDre(de: string, ate: string, regime: string): Promise<ResultadoAction<ResultadoDoPeriodo>> {
  return executar(async () => {
    const [a, b] = periodo(de, ate);
    return core.resultadoDoPeriodo(await empresa(), a, b, regime === "caixa" ? "caixa" : "competencia");
  });
}

export async function obterFluxoDeCaixa(de: string, ate: string, por: string): Promise<ResultadoAction<FluxoDeCaixa>> {
  return executar(async () => {
    const [a, b] = periodo(de, ate);
    return core.fluxoDeCaixa(await empresa(), a, b, por === "mes" ? "mes" : "dia", hojeNoBrasil());
  });
}

export async function obterRentabilidade(): Promise<ResultadoAction<ProjetoRentavel[]>> {
  return executar(async () => core.rentabilidadeDosProjetos(await empresa()));
}
