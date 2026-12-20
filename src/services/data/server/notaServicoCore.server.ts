import "server-only";

import { Prisma, type NotaServico } from "@prisma/client";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { deCentavos, paraCentavos } from "@/lib/centavos";
import { faltaParaNota } from "@/lib/erp/empresaFiscal";
import { lerResposta, montarDps, type RespostaDoEmissor, type StatusNota } from "@/lib/erp/notaServico";
import type { NotaResumo, OpcoesDaNota } from "@/types/notaServico";
import { ErroDeNegocio } from "./resultado.server";

/**
 * Emissão pela Focus NFe. Variáveis: FOCUS_NFE_TOKEN (da empresa), FOCUS_NFE_CNPJ (só essa empresa emite),
 * FOCUS_NFE_AMBIENTE ("producao" vale; o resto é teste), FOCUS_NFE_SERIE. FOCUS_NFE_URL só fora de produção.
 * O certificado A1 fica na Focus, nunca no Elo.
 */
export interface Contexto {
  empresaId: string;
  nome: string;
}

export interface Dependencias {
  ibgePorCep: (cep: string) => Promise<number | null>;
  agora: () => Date;
}

const padrao: Dependencias = {
  agora: () => new Date(),
  async ibgePorCep(cep) {
    const d = cep.replace(/\D/g, "");
    if (d.length !== 8) return null;
    try {
      const r = await fetch(`https://viacep.com.br/ws/${d}/json/`, { signal: AbortSignal.timeout(8_000) });
      const j = (await r.json()) as { ibge?: string };
      return j.ibge ? Number(j.ibge) : null;
    } catch {
      return null;
    }
  },
};

const HOSTS = { homologacao: "https://homologacao.focusnfe.com.br", producao: "https://api.focusnfe.com.br" };

function configuracao() {
  const token = process.env.FOCUS_NFE_TOKEN;
  const cnpj = (process.env.FOCUS_NFE_CNPJ ?? "").replace(/\D/g, "");
  if (!token || !cnpj) return null;
  const ambiente = process.env.FOCUS_NFE_AMBIENTE === "producao" ? "producao" : "homologacao";
  const teste = process.env.NODE_ENV === "production" ? undefined : process.env.FOCUS_NFE_URL;
  return { token, cnpj, ambiente: ambiente as "producao" | "homologacao", host: teste || HOSTS[ambiente], serie: Number(process.env.FOCUS_NFE_SERIE) || 1 };
}

type Configuracao = NonNullable<ReturnType<typeof configuracao>>;

async function chamar(cfg: Configuracao, metodo: "GET" | "POST" | "DELETE", caminho: string, corpo?: object) {
  try {
    const r = await fetch(`${cfg.host}/v2/${caminho}`, {
      method: metodo,
      headers: { Authorization: `Basic ${Buffer.from(`${cfg.token}:`).toString("base64")}`, "Content-Type": "application/json" },
      body: corpo && JSON.stringify(corpo),
      cache: "no-store",
      signal: AbortSignal.timeout(30_000),
    });
    const j = (await r.json().catch(() => null)) as Record<string, unknown> | null;
    if (!r.ok) console.error("focusNfe", r.status, j?.codigo, j?.mensagem);
    return { http: r.status, corpo: j };
  } catch (e) {
    console.error("focusNfe", e instanceof Error ? e.message : e);
    return { http: 0, corpo: null };
  }
}

/** A empresa, o que falta para emitir e a configuração (só quando é a empresa liberada). */
async function prontidao(empresaId: string) {
  const empresa = await prisma.empresa.findUniqueOrThrow({ where: { id: empresaId } });
  const cfg = configuracao();
  const liberada = cfg && empresa.documento === cfg.cnpj ? cfg : null;
  const falta = faltaParaNota(Object.fromEntries(Object.entries(empresa).map(([k, v]) => [k, v ?? undefined])));
  const pendencias = [
    ...(liberada ? [] : ["A emissão de notas ainda não foi ativada para esta empresa."]),
    ...(falta.length ? [`Complete em Configurações: ${falta.join(", ")}.`] : []),
  ];
  return { empresa, cfg: liberada, pendencias };
}

const resumo = (n: NotaServico & { cliente: { razaoSocial: string; documento: string } }): NotaResumo => ({
  id: n.id,
  status: n.status as StatusNota,
  mensagem: n.mensagem ?? undefined,
  numero: n.numero ?? undefined,
  numeroDps: n.numeroDps,
  data: n.criadoEm.slice(0, 10),
  dataCompetencia: n.dataCompetencia,
  clienteId: n.clienteId,
  cliente: n.cliente.razaoSocial,
  documento: n.cliente.documento,
  descricao: n.descricao,
  codigoServico: n.codigoServico,
  valor: deCentavos(n.valorCentavos),
  issRetido: n.issRetido,
  teste: n.ambiente !== "producao",
  urlPdf: n.urlPdf ?? undefined,
  urlXml: n.urlXml ?? undefined,
  urlPortal: n.urlPortal ?? undefined,
});

const comCliente = { cliente: { select: { razaoSocial: true, documento: true } } } as const;

export async function listarNotas(empresaId: string, limite = 500): Promise<NotaResumo[]> {
  const notas = await prisma.notaServico.findMany({ where: { empresaId }, include: comCliente, orderBy: { criadoEm: "desc" }, take: limite });
  return notas.map(resumo);
}

export async function opcoesDaNota(empresaId: string, orcamentoId?: string): Promise<OpcoesDaNota> {
  const { cfg, pendencias } = await prontidao(empresaId);
  const [clientes, ultima, orcamento] = await Promise.all([
    prisma.cliente.findMany({ where: { empresaId }, select: { id: true, razaoSocial: true, documento: true }, orderBy: { razaoSocial: "asc" } }),
    prisma.notaServico.findFirst({ where: { empresaId, status: { in: ["autorizada", "cancelada"] } }, orderBy: { criadoEm: "desc" } }),
    orcamentoId ? prisma.orcamento.findFirst({ where: { id: orcamentoId, empresaId } }) : null,
  ]);
  return {
    pendencias,
    teste: cfg?.ambiente !== "producao",
    clientes: clientes.map((c) => ({ id: c.id, nome: c.razaoSocial, documento: c.documento })),
    padrao: { codigoServico: ultima?.codigoServico ?? "", percentualTributos: ultima?.percentualTributos ?? null },
    orcamento: orcamento ? { id: orcamento.id, clienteId: orcamento.clienteId, descricao: orcamento.titulo, valor: deCentavos(orcamento.totalCentavos) } : undefined,
  };
}

const entradaSchema = z
  .object({
    id: z.string().uuid(),
    clienteId: z.string().uuid("Escolha o cliente."),
    orcamentoId: z.string().uuid().optional(),
    dataCompetencia: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Data inválida."),
    descricao: z.string().trim().min(10, "Descreva o serviço (pelo menos 10 letras).").max(1000),
    codigoServico: z.string().regex(/^\d{6}$/, "O código de tributação nacional tem 6 números."),
    valor: z.number().positive("Informe o valor.").max(100_000_000),
    issRetido: z.boolean(),
    percentualTributos: z.number().min(0).max(99).nullable().optional(),
    cepServico: z.string().trim().max(10).optional(),
  })
  .strict();

async function gravar(id: string, r: RespostaDoEmissor) {
  const n = await prisma.notaServico.update({
    where: { id },
    // Campos ausentes na resposta não apagam o que já se sabia (undefined não altera).
    data: { status: r.status, mensagem: r.mensagem ?? null, numero: r.numero, codigoVerificacao: r.codigoVerificacao, urlPortal: r.urlPortal, urlPdf: r.urlPdf, urlXml: r.urlXml, atualizadoEm: new Date().toISOString() },
    include: comCliente,
  });
  return resumo(n);
}

export async function emitirNota(ctx: Contexto, entrada: unknown, dep: Dependencias = padrao): Promise<NotaResumo> {
  const lido = entradaSchema.safeParse(entrada);
  if (!lido.success) throw new ErroDeNegocio(lido.error.issues[0]?.message ?? "Dados inválidos.");
  const d = lido.data;
  const { empresaId } = ctx;

  // O mesmo formulário enviado duas vezes devolve a nota que já existe.
  const repetida = await prisma.notaServico.findFirst({ where: { id: d.id, empresaId }, include: comCliente });
  if (repetida) return resumo(repetida);

  const { empresa, cfg, pendencias } = await prontidao(empresaId);
  if (!cfg || pendencias.length) throw new ErroDeNegocio(pendencias.join(" "));
  const hoje = dep.agora().toLocaleDateString("sv-SE", { timeZone: "America/Sao_Paulo" });
  if (d.dataCompetencia > hoje) throw new ErroDeNegocio("A data do serviço não pode ser no futuro.");
  const cliente = await prisma.cliente.findFirst({ where: { id: d.clienteId, empresaId } });
  if (!cliente) throw new ErroDeNegocio("Cliente não encontrado.");
  if (d.orcamentoId && !(await prisma.orcamento.findFirst({ where: { id: d.orcamentoId, empresaId }, select: { id: true } }))) throw new ErroDeNegocio("Orçamento não encontrado.");

  const valorCentavos = paraCentavos(d.valor);
  const pendente = await prisma.notaServico.findFirst({ where: { empresaId, ambiente: cfg.ambiente, clienteId: cliente.id, valorCentavos, descricao: d.descricao, status: { in: ["processando", "incerta"] } } });
  if (pendente) throw new ErroDeNegocio("Já existe uma nota igual aguardando o emissor. Atualize aquela antes de emitir outra.");

  const municipio = await dep.ibgePorCep(empresa.cep ?? "");
  if (!municipio) throw new ErroDeNegocio("Não consegui identificar o município pelo CEP da empresa. Confira o CEP em Configurações.");
  const municipioServico = d.cepServico ? await dep.ibgePorCep(d.cepServico) : municipio;
  if (!municipioServico) throw new ErroDeNegocio("CEP do local do serviço não encontrado.");
  const municipioCliente = cliente.cep && cliente.logradouro && cliente.numero && cliente.bairro ? await dep.ibgePorCep(cliente.cep) : null;

  const reservar = async () => {
    const chave = { empresaId, ambiente: cfg.ambiente, serie: cfg.serie };
    const ultima = await prisma.notaServico.aggregate({ where: chave, _max: { numeroDps: true } });
    const agora = dep.agora().toISOString();
    return prisma.notaServico.create({
      data: {
        ...chave,
        id: d.id,
        numeroDps: (ultima._max.numeroDps ?? 0) + 1,
        status: "incerta",
        mensagem: "Envio em andamento.",
        clienteId: cliente.id,
        orcamentoId: d.orcamentoId,
        dataCompetencia: d.dataCompetencia,
        descricao: d.descricao,
        codigoServico: d.codigoServico,
        valorCentavos,
        issRetido: d.issRetido,
        percentualTributos: d.percentualTributos ?? null,
        cepServico: d.cepServico,
        criadoPorNome: ctx.nome,
        criadoEm: agora,
        atualizadoEm: agora,
      },
    });
  };
  // Duas pessoas emitindo juntas disputam o mesmo número: a que perder tenta o seguinte.
  let nota: NotaServico | null = null;
  for (let tentativa = 0; !nota; tentativa++) {
    try {
      nota = await reservar();
    } catch (e) {
      if (!(e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") || tentativa >= 4) throw e;
      const mesma = await prisma.notaServico.findFirst({ where: { id: d.id, empresaId }, include: comCliente });
      if (mesma) return resumo(mesma);
    }
  }

  const dps = montarDps({
    emitidaEm: dep.agora(),
    serie: nota.serie,
    numeroDps: nota.numeroDps,
    dataCompetencia: d.dataCompetencia,
    prestador: { cnpj: empresa.documento, inscricaoMunicipal: empresa.inscricaoMunicipal ?? undefined, regimeTributario: empresa.regimeTributario ?? "1", codigoMunicipio: municipio },
    tomador: {
      documento: cliente.documento,
      nome: cliente.razaoSocial,
      email: cliente.email ?? undefined,
      telefone: cliente.telefone ?? undefined,
      endereco: municipioCliente ? { codigoMunicipio: municipioCliente, cep: cliente.cep!, logradouro: cliente.logradouro!, numero: cliente.numero!, complemento: cliente.complemento ?? undefined, bairro: cliente.bairro! } : undefined,
    },
    codigoMunicipioServico: municipioServico,
    codigoServico: d.codigoServico,
    descricao: d.descricao,
    valorCentavos: Number(valorCentavos),
    issRetido: d.issRetido,
    percentualTributos: d.percentualTributos,
  });
  const r = await chamar(cfg, "POST", `nfsen?ref=${nota.id}`, dps);
  return gravar(nota.id, lerResposta(r.http, r.corpo, cfg.host));
}

/** A nota da empresa, no mesmo ambiente em que está configurado o emissor. */
async function notaEmitida(empresaId: string, id: string) {
  const { cfg } = await prontidao(empresaId);
  if (!cfg) throw new ErroDeNegocio("A emissão de notas ainda não foi ativada para esta empresa.");
  const nota = await prisma.notaServico.findFirst({ where: { id, empresaId }, include: comCliente });
  if (!nota) throw new ErroDeNegocio("Nota não encontrada.");
  if (nota.ambiente !== cfg.ambiente) throw new ErroDeNegocio("Esta nota é de outro ambiente (teste ou produção) e não pode ser consultada agora.");
  return { cfg, nota };
}

export async function atualizarNota(ctx: Contexto, id: string): Promise<NotaResumo> {
  const { cfg, nota } = await notaEmitida(ctx.empresaId, id);
  if (nota.status === "cancelada") return resumo(nota);
  const r = await chamar(cfg, "GET", `nfsen/${nota.id}`);
  if (r.http === 404) {
    // Logo depois do envio o emissor pode ainda não ter registrado; só desiste passados alguns minutos.
    if (Date.now() - Date.parse(nota.criadoEm) < 5 * 60_000) return resumo(nota);
    return gravar(nota.id, { status: "rejeitada", mensagem: "A nota não chegou ao emissor. Pode emitir de novo." });
  }
  const lida = lerResposta(r.http, r.corpo, cfg.host);
  // Uma consulta que falhou não rebaixa o que já se sabe.
  if (lida.status === "incerta" || (r.http >= 400 && lida.status === "rejeitada")) throw new ErroDeNegocio(lida.mensagem ?? "Não consegui consultar a nota agora.");
  return gravar(nota.id, lida);
}

export async function cancelarNota(ctx: Contexto, id: string, justificativa: string): Promise<NotaResumo> {
  const motivo = justificativa.trim();
  if (motivo.length < 15 || motivo.length > 255) throw new ErroDeNegocio("Explique o motivo do cancelamento com 15 a 255 letras.");
  const { cfg, nota } = await notaEmitida(ctx.empresaId, id);
  if (nota.status !== "autorizada") throw new ErroDeNegocio("Só uma nota autorizada pode ser cancelada.");
  const r = await chamar(cfg, "DELETE", `nfsen/${nota.id}`, { justificativa: motivo });
  if (r.corpo?.status !== "cancelado") throw new ErroDeNegocio(lerResposta(r.http, r.corpo, cfg.host).mensagem ?? "O emissor não confirmou o cancelamento.");
  const agora = new Date().toISOString();
  return resumo(await prisma.notaServico.update({ where: { id: nota.id }, data: { status: "cancelada", mensagem: null, justificativa: `${motivo} (${ctx.nome})`, canceladaEm: agora, atualizadoEm: agora }, include: comCliente }));
}
