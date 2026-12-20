"use server";

import { exigirGestaoAction, exigirGestaoEscritaAction } from "@/lib/auth/dal";
import { temAlgumModulo } from "@/lib/auth/modulos";
import type { ResultadoAction } from "@/types";
import type { OpcoesOrcamento, OrcamentoDetalhado, ResumoOrcamento } from "@/types/orcamento";
import * as core from "./orcamentosCore.server";
import { ErroDeNegocio, executar } from "./resultado.server";

// Orçamentos: a regra está em orcamentosCore.server.ts; aqui só se confere quem chama.

const ler = async () => {
  const s = await exigirGestaoAction("orcamentos");
  return { empresaId: s.empresaId, nome: s.nome, usuarioId: s.usuarioId };
};
const escrever = async () => {
  const s = await exigirGestaoEscritaAction("orcamentos");
  return { empresaId: s.empresaId, nome: s.nome, usuarioId: s.usuarioId };
};

export async function listarOrcamentos(): Promise<ResultadoAction<ResumoOrcamento[]>> {
  return executar(async () => core.listarOrcamentos(await ler()));
}

export async function obterOrcamento(id: string): Promise<ResultadoAction<OrcamentoDetalhado>> {
  return executar(async () => core.obterOrcamento(await ler(), id));
}

export async function opcoesDoOrcamento(): Promise<ResultadoAction<OpcoesOrcamento>> {
  return executar(async () => core.opcoesDoOrcamento(await ler()));
}

export async function salvarOrcamento(entrada: unknown, id?: string, versao?: string): Promise<ResultadoAction<{ id: string }>> {
  return executar(async () => core.salvarOrcamento(await escrever(), entrada, id, versao));
}

export async function responderOrcamento(id: string, status: string, motivo?: string): Promise<ResultadoAction<OrcamentoDetalhado>> {
  return executar(async () => core.responderOrcamento(await escrever(), id, status, motivo));
}

export async function aprovarOrcamento(id: string, entrada: unknown): Promise<ResultadoAction<OrcamentoDetalhado>> {
  return executar(async () => {
    const sessao = await exigirGestaoEscritaAction("orcamentos");
    // Aprovar lança contas a receber: quem não mexe no contas a receber não aprova.
    if (!temAlgumModulo(sessao, ["contas_receber"])) throw new ErroDeNegocio("Aprovar lança contas a receber. Peça a quem tem o módulo Contas a receber.");
    return core.aprovarOrcamento({ empresaId: sessao.empresaId, nome: sessao.nome }, id, entrada);
  });
}
