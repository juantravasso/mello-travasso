import "server-only";
import { prisma } from "@/lib/prisma";
import { escaparHtml } from "@/lib/email/escapar";
import type { MensagemEmail } from "@/lib/email/enviar.server";
import { MARCA } from "@/lib/marca";
import { urlDoSite } from "@/lib/rede/site";
import { codigoDoAtendimento, HUMANO_POR_MS, lerMemoria, TEXTOS_ASSISTENTE, type ComandoDaEquipe } from "@/lib/whatsapp/assistente";

// Atendimento humano pelo WhatsApp: avisa a equipe quando alguém pede um atendente, lista quem está sendo atendido e
// encerra (o robô volta a responder). Quem chama já conferiu quem é: página de administração, número vinculado de um
// administrador da plataforma ou o próprio aparelho do Elo.

type Enviar = (chatId: string, texto: string) => Promise<void>;

export interface AtendimentoAberto {
  usuarioId: string;
  codigo: string;
  nome: string;
  empresa: string;
  numero?: string;
  /** Última mexida: o pedido ou a última resposta do atendente (ISO). */
  desde: string;
  /** Quando o robô volta sozinho (ISO). */
  ate: string;
  ultimoAssunto?: string;
}

export async function atendimentosAbertos(agora: Date = new Date()): Promise<AtendimentoAberto[]> {
  const linhas = await prisma.conversaWhatsapp.findMany({
    where: { humanoAte: { gt: agora.toISOString() } },
    orderBy: { humanoAte: "asc" },
    take: 200,
    select: {
      usuarioId: true,
      humanoAte: true,
      mensagens: true,
      empresa: { select: { razaoSocial: true, nomeFantasia: true } },
      usuario: { select: { nome: true, vinculoWhatsapp: { select: { numero: true } } } },
    },
  });
  return linhas.map((l) => ({
    usuarioId: l.usuarioId,
    codigo: codigoDoAtendimento(l.usuarioId),
    nome: l.usuario.nome,
    empresa: l.empresa.nomeFantasia || l.empresa.razaoSocial,
    numero: l.usuario.vinculoWhatsapp?.numero ?? undefined,
    desde: new Date(Date.parse(l.humanoAte!) - HUMANO_POR_MS).toISOString(),
    ate: l.humanoAte!,
    ultimoAssunto: lerMemoria(l.mensagens, agora).findLast((m) => m.papel === "usuario")?.texto.slice(0, 200),
  }));
}

/** Avisa os administradores no WhatsApp (número vinculado) e por e-mail. Um canal que falha não impede o outro. Devolve quantos avisos saíram. */
export async function avisarEquipe(usuarioId: string, deps: { enviar: Enviar; enviarEmail?: (m: MensagemEmail) => Promise<boolean> }, agora: Date = new Date()): Promise<number> {
  const a = (await atendimentosAbertos(agora)).find((x) => x.usuarioId === usuarioId);
  if (!a) return 0;
  const linhas = [
    `${a.nome} (${a.empresa}) quer falar com um atendente.`,
    ...(a.numero ? [`Número: +${a.numero}`] : []),
    ...(a.ultimoAssunto ? [`Último assunto com o assistente: "${a.ultimoAssunto}"`] : []),
  ];
  const admins = await prisma.usuario.findMany({
    where: { papelPlataforma: "admin", vinculoWhatsapp: { verificadoEm: { not: null }, chatId: { not: null } } },
    select: { vinculoWhatsapp: { select: { chatId: true } } },
  });
  const texto = [
    `🔔 *Pedido de atendimento*`,
    ...linhas,
    "",
    "Responda pelo aparelho do WhatsApp do Elo. Enquanto isso o assistente fica quieto nessa conversa.",
    `Quando terminar, mande aqui *ENCERRAR ${a.codigo}* e o assistente volta a atender.`,
  ].join("\n");
  const envios = admins.map((x) => deps.enviar(x.vinculoWhatsapp!.chatId!, texto).then(() => true));
  if (deps.enviarEmail) {
    const corpo = [...linhas, "", `Responda pelo aparelho do WhatsApp do Elo. Para encerrar: ${urlDoSite()}/admin/atendimentos`];
    envios.push(
      deps.enviarEmail({
        para: MARCA.emailContato,
        assunto: `Atendimento no WhatsApp: ${a.nome} (${a.empresa})`.replace(/[\r\n]+/g, " "),
        texto: corpo.join("\n"),
        html: corpo.map((l) => `<p>${escaparHtml(l)}</p>`).join(""),
        chaveIdempotencia: `atendimento:${usuarioId}:${a.ate}`,
      }),
    );
  }
  const saiu = (await Promise.allSettled(envios)).filter((r) => r.status === "fulfilled" && r.value).length;
  if (saiu === 0) console.error("[whatsapp/atendimento] ninguém da equipe foi avisado");
  return saiu;
}

/** Devolve a conversa ao assistente e avisa a pessoa. false: não havia atendimento aberto (ou outro já encerrou). */
export async function encerrarAtendimento(usuarioId: string, enviar: Enviar, agora: Date = new Date()): Promise<boolean> {
  const iso = agora.toISOString();
  const { count } = await prisma.conversaWhatsapp.updateMany({ where: { usuarioId, humanoAte: { gt: iso } }, data: { humanoAte: null, atualizadoEm: iso } });
  if (count === 0) return false;
  const vinculo = await prisma.vinculoWhatsapp.findUnique({ where: { usuarioId }, select: { chatId: true } });
  if (vinculo?.chatId) await enviar(vinculo.chatId, TEXTOS_ASSISTENTE.atendimentoEncerrado).catch(() => console.error("[whatsapp/atendimento] aviso de encerramento não enviado"));
  return true;
}

/** O atendente escreveu #encerrar na própria conversa, pelo aparelho do Elo. */
export async function encerrarPeloAparelho(chatId: string, enviar: Enviar, agora: Date = new Date()): Promise<boolean> {
  const vinculo = await prisma.vinculoWhatsapp.findUnique({ where: { chatId }, select: { usuarioId: true, verificadoEm: true } });
  return vinculo?.verificadoEm ? encerrarAtendimento(vinculo.usuarioId, enviar, agora) : false;
}

/** ATENDIMENTOS / ENCERRAR <código> mandados por um administrador. null: não é da equipe, segue a conversa normal. */
export async function responderComandoDaEquipe(usuarioId: string, comando: ComandoDaEquipe, enviar: Enviar, agora: Date = new Date()): Promise<string | null> {
  const admin = await prisma.usuario.findFirst({ where: { id: usuarioId, papelPlataforma: "admin" }, select: { id: true } });
  if (!admin) return null;
  const abertos = await atendimentosAbertos(agora);
  const lista = abertos.slice(0, 20).map((a) => `• ${a.nome} (${a.empresa}): *ENCERRAR ${a.codigo}*`);
  if (abertos.length === 0) return "Nenhum atendimento aberto.";
  if (comando.tipo === "listar") return ["*Atendimentos abertos*", ...lista].join("\n");
  const alvos = comando.codigo ? abertos.filter((a) => a.codigo === comando.codigo) : abertos;
  if (alvos.length !== 1) return [alvos.length === 0 ? "Não achei atendimento aberto com esse código." : "Há mais de um atendimento aberto. Qual?", ...lista].join("\n");
  const a = alvos[0]!;
  if (!(await encerrarAtendimento(a.usuarioId, enviar, agora))) return "Esse atendimento já tinha sido encerrado.";
  return `Atendimento de ${a.nome} (${a.empresa}) encerrado. O assistente voltou a responder.`;
}

