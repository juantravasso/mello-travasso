"use server";

import { z } from "zod";
import { exigirAdminAction } from "@/lib/auth/dal";
import { prisma } from "@/lib/prisma";
import { enviarTexto } from "@/lib/whatsapp/cliente.server";
import type { ResultadoAction } from "@/types";
import { registrarLogAdmin } from "./adminLog.server";
import { atendimentosAbertos, encerrarAtendimento, type AtendimentoAberto } from "./atendimentoCore.server";
import { ErroDeNegocio, executar } from "./resultado.server";

/** Conversas do WhatsApp em que o robô está quieto porque uma pessoa da equipe atende. */
export async function listarAtendimentosAdmin(): Promise<AtendimentoAberto[]> {
  await exigirAdminAction();
  return atendimentosAbertos();
}

export async function encerrarAtendimentoAdmin(usuarioId: string): Promise<ResultadoAction<null>> {
  const sessao = await exigirAdminAction();
  return executar(async () => {
    const id = z.string().uuid().safeParse(usuarioId);
    if (!id.success) throw new ErroDeNegocio("Atendimento não encontrado.");
    if (!(await encerrarAtendimento(id.data, enviarTexto))) throw new ErroDeNegocio("Esse atendimento já tinha sido encerrado.");
    await registrarLogAdmin(prisma, sessao.usuarioId, "atendimento_whatsapp_encerrado", "usuario", id.data, {});
    return null;
  });
}
