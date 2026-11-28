import "server-only";
import { prisma } from "@/lib/prisma";
import { ACESSO, MODULOS_DE_GESTAO, temAlgumModulo } from "@/lib/auth/modulos";
import { urlDoSite } from "@/lib/rede/site";
import { agoraNoFuso } from "@/lib/whatsapp/assistente";
import { configWhatsapp, enviarTexto } from "@/lib/whatsapp/cliente.server";
import { HORA_RESUMO_DIARIO, textoResumoDiario, type TotalResumo } from "@/lib/whatsapp/resumoDiario";
import type { ContaFinanceira } from "@/types";
import * as calendario from "./calendarioCore.server";
import * as contas from "./contasCore.server";
import { autorizarChat } from "./whatsappAutor.server";

// Resumo do dia pelo WhatsApp, para quem ligou (desligado por padrão). Roda junto com o agendador dos lembretes: a
// cada passada, quem ainda não recebeu o de hoje e já passou das 8h (no fuso da empresa) recebe um. Cada pessoa só vê
// o que já vê no app (mesmo núcleo de contas e calendário, mesmas permissões). Dia sem nada não gera mensagem.

export interface OpcoesResumoDiario {
  agora?: Date;
  enviar?: ((chatId: string, texto: string) => Promise<void>) | null;
  apenasEmpresas?: string[];
  limite?: number;
}

export interface ResultadoResumoDiario {
  enviados: number;
  vazios: number;
  falhas: number;
}

function horaLocal(agora: Date, fuso: string): number {
  return Number(agora.toLocaleString("en-US", { timeZone: fuso, hour: "2-digit", hourCycle: "h23" }));
}

function totalDe(lista: ContaFinanceira[]): TotalResumo {
  const ordenada = [...lista].sort((a, b) => b.valor - a.valor);
  return {
    total: Math.round(lista.reduce((s, c) => s + c.valor, 0) * 100) / 100,
    quantidade: lista.length,
    itens: ordenada.map((c) => ({ nome: c.favorecidoOuCliente, valor: c.valor })),
  };
}

export async function processarResumosDiarios(opcoes: OpcoesResumoDiario = {}): Promise<ResultadoResumoDiario> {
  const agora = opcoes.agora ?? new Date();
  const enviar = opcoes.enviar !== undefined ? opcoes.enviar : configWhatsapp() ? enviarTexto : null;
  const r: ResultadoResumoDiario = { enviados: 0, vazios: 0, falhas: 0 };
  if (!enviar) return r;

  const vinculos = await prisma.vinculoWhatsapp.findMany({
    where: {
      resumoDiarioAtivo: true,
      verificadoEm: { not: null },
      chatId: { not: null },
      ...(opcoes.apenasEmpresas ? { usuario: { empresaId: { in: opcoes.apenasEmpresas } } } : {}),
    },
    select: { id: true, chatId: true, resumoDiarioEnviadoEm: true, usuario: { select: { empresa: { select: { fusoHorario: true } } } } },
    take: opcoes.limite ?? 200,
  });

  for (const v of vinculos) {
    const fuso = v.usuario.empresa.fusoHorario;
    const { hoje } = agoraNoFuso(agora, fuso);
    if (v.resumoDiarioEnviadoEm === hoje || horaLocal(agora, fuso) < HORA_RESUMO_DIARIO || !v.chatId) continue;

    // Marca antes de enviar: duas passadas em paralelo não mandam dois resumos. Falha no envio desmarca (tenta de novo).
    const marcado = await prisma.vinculoWhatsapp.updateMany({
      where: { id: v.id, resumoDiarioAtivo: true, OR: [{ resumoDiarioEnviadoEm: null }, { resumoDiarioEnviadoEm: { not: hoje } }] },
      data: { resumoDiarioEnviadoEm: hoje },
    });
    if (marcado.count === 0) continue;

    try {
      // As mesmas barreiras do assistente: número vinculado, acesso à gestão, empresa não suspensa.
      const autor = await autorizarChat(v.chatId, { modulos: MODULOS_DE_GESTAO, permitirSomenteLeitura: true });
      if (typeof autor === "string") {
        r.vazios++;
        continue;
      }
      const ctx: contas.ContextoContas = { empresaId: autor.empresaId, nome: autor.nome, papel: autor.pessoa.papel, modulos: autor.pessoa.modulos };
      const vePagar = temAlgumModulo(autor.pessoa, ACESSO.contasPagarLer);
      const veReceber = temAlgumModulo(autor.pessoa, ACESSO.contasReceberLer);
      const veAgenda = temAlgumModulo(autor.pessoa, ACESSO.calendario);
      const [deHoje, resumo, agenda] = await Promise.all([
        vePagar || veReceber ? contas.listarContas(ctx, { status: "em_aberto", dataInicio: hoje, dataFim: hoje, limite: 200 }) : Promise.resolve([]),
        vePagar || veReceber ? contas.resumoFinanceiro(ctx, hoje, hoje, hoje) : Promise.resolve(null),
        veAgenda ? calendario.listarNoPeriodo({ usuarioId: autor.usuarioId, empresaId: autor.empresaId }, hoje, hoje, agora) : Promise.resolve(null),
      ]);
      const texto = textoResumoDiario({
        nome: autor.nome,
        hoje,
        pagarHoje: vePagar ? totalDe(deHoje.filter((c) => c.tipo === "pagar")) : null,
        receberHoje: veReceber ? totalDe(deHoje.filter((c) => c.tipo === "receber")) : null,
        pagarAtrasado: resumo?.pagarAtrasado ?? null,
        receberAtrasado: resumo?.receberAtrasado ?? null,
        agenda: agenda ? agenda.itens.filter((c) => c.status === "agendado").map((c) => ({ hora: c.diaInteiro ? null : (c.horaInicio ?? null), titulo: c.titulo })) : null,
        link: `${urlDoSite()}/dashboard`,
      });
      if (!texto) {
        r.vazios++;
        continue;
      }
      await enviar(v.chatId, texto);
      r.enviados++;
    } catch (erro) {
      console.error("[resumo-diario] falha:", erro instanceof Error ? erro.name : "erro");
      r.falhas++;
      await prisma.vinculoWhatsapp.updateMany({ where: { id: v.id, resumoDiarioEnviadoEm: hoje }, data: { resumoDiarioEnviadoEm: v.resumoDiarioEnviadoEm } });
    }
  }
  return r;
}
