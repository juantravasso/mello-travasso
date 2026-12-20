"use server";

import { exigirGestaoAction, exigirSessaoAction } from "@/lib/auth/dal";
import { relatorioPorChave } from "@/lib/erp/relatorios";
import type { ResultadoAction } from "@/types";
import type { DesempenhoUsuario, RelatorioGerado } from "@/types/relatorio";
import * as core from "./relatoriosCore.server";
import { ErroDeNegocio, executar } from "./resultado.server";

const hojeNoBrasil = () => new Date().toLocaleDateString("sv-SE", { timeZone: "America/Sao_Paulo" });

export async function gerarRelatorio(chave: string, de: string, ate: string): Promise<ResultadoAction<RelatorioGerado>> {
  return executar(async () => {
    const def = relatorioPorChave(chave);
    if (!def || def.href) throw new ErroDeNegocio("Relatório não encontrado.");
    const sessao = await exigirGestaoAction(def.modulo);
    return core.gerarRelatorio(sessao.empresaId, chave, de, ate, hojeNoBrasil());
  });
}

/** Só o responsável pela empresa vê o que cada pessoa vendeu. */
export async function desempenhoDoUsuario(usuarioId: string, de: string, ate: string): Promise<ResultadoAction<DesempenhoUsuario>> {
  return executar(async () => {
    const sessao = await exigirSessaoAction();
    if (sessao.papel !== "dono") throw new ErroDeNegocio("Só o responsável pela empresa vê o resumo por usuário.");
    return core.desempenhoDoUsuario(sessao.empresaId, usuarioId, de, ate);
  });
}
