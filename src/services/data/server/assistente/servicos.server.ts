import "server-only";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { deCentavos, paraCentavos } from "@/lib/centavos";
import { totaisDoOrcamento } from "@/lib/erp/orcamento";
import { normalizarBusca } from "@/lib/rede/texto";
import type { NotaResumo } from "@/types/notaServico";
import { atualizarNota, cancelarNota, emitirNota, opcoesDaNota } from "../notaServicoCore.server";
import { nomeDoPdf, orcamentoEmPdf } from "@/lib/erp/orcamentoPdf";
import { aprovarOrcamento, obterOrcamento, responderOrcamento, salvarOrcamento, type ContextoOrcamento } from "../orcamentosCore.server";
import { clientePeloNome } from "./cadastros.server";
import { data, ferramenta, PedidoIncompleto, real, type ContextoFerramenta, type Ferramenta } from "./ferramentas.server";

// Orçamento de serviço (criar, marcar, aprovar) e nota de serviço (emitir, consultar, cancelar) pelo WhatsApp.
// Tudo que grava ou emite só com o SIM da pessoa.

const CONFIRMA = "Responda *SIM* para confirmar ou *NÃO* para cancelar.";
const dia = (d: string) => d.split("-").reverse().join("/");
const maisDias = (hoje: string, dias: number) => new Date(Date.parse(`${hoje}T12:00:00Z`) + dias * 86_400_000).toISOString().slice(0, 10);
const numero = z.number().int().positive();

function contexto(ctx: ContextoFerramenta, escrever = true): ContextoOrcamento {
  if (escrever && ctx.somenteLeitura) throw new PedidoIncompleto("A empresa está em modo somente leitura (o teste acabou): não dá para criar nem emitir. Diga isso ao usuário.");
  return { empresaId: ctx.contas.empresaId, nome: ctx.contas.nome, usuarioId: ctx.usuarioId };
}

async function orcamentoPeloNumero(empresaId: string, n: number) {
  const o = await prisma.orcamento.findFirst({ where: { empresaId, numero: n }, select: { id: true, numero: true, status: true, titulo: true, totalCentavos: true, cliente: { select: { razaoSocial: true, nomeFantasia: true } } } });
  if (!o) throw new PedidoIncompleto(`Não há orçamento nº ${n}. Pergunte o número certo.`);
  return { ...o, clienteNome: o.cliente.nomeFantasia || o.cliente.razaoSocial, total: deCentavos(o.totalCentavos) };
}

// ---------------------------------------------------------------------------------------------------------------------
// Criar orçamento

const itemOrcamento = z
  .object({
    tipo: z.enum(["servico", "material"]).default("servico"),
    descricao: z.string().trim().min(1).max(300),
    quantidade: z.number().positive().max(1_000_000).default(1),
    unidade: z.string().trim().max(20).optional(),
    valor_unitario: z.number().min(0).max(1_000_000_000),
  })
  .strict();

const dadosNovoOrcamento = z
  .object({
    clienteId: z.string().uuid(),
    titulo: z.string().min(3).max(120),
    data,
    validadeAte: data,
    endereco: z.string().max(200).optional(),
    itens: z.array(z.object({ tipo: z.enum(["servico", "material"]), descricao: z.string(), unidade: z.string().optional(), quantidade: z.number(), valorUnitario: z.number() }).strict()).min(1).max(200),
    desconto: z.number().min(0),
    condicoes: z.string().max(1000).optional(),
    prazo: z.string().max(200).optional(),
    observacao: z.string().max(2000).optional(),
  })
  .strict();

const criarOrcamento = ferramenta({
  nome: "criar_orcamento",
  descricao:
    "PROPÕE criar um orçamento de serviço para um cliente já cadastrado (cadastrar_cliente antes, se não existir). Precisa do cliente, do que será feito (titulo) e das linhas com valor. Validade padrão: 15 dias. Não envia nada ao cliente: só cria. O usuário confirma com SIM.",
  entrada: z
    .object({
      cliente: z.string().trim().min(1).max(120).describe("Nome ou CPF/CNPJ do cliente"),
      titulo: z.string().trim().min(3).max(120).describe("Qual é o serviço (ex.: 'Pintura do apartamento 302')"),
      itens: z.array(itemOrcamento).min(1).max(50),
      desconto: z.number().min(0).max(1_000_000_000).default(0),
      validade_dias: z.number().int().min(1).max(365).default(15),
      prazo: z.string().trim().max(200).optional().describe("Prazo de execução, se a pessoa disser"),
      condicoes: z.string().trim().max(1000).optional().describe("Condições de pagamento, se disser"),
      endereco: z.string().trim().max(200).optional(),
      observacao: z.string().trim().max(2000).optional(),
    })
    .strict(),
  modulos: ["orcamentos"],
  async executar(ctx, a) {
    const c = contexto(ctx);
    const cliente = await clientePeloNome(c.empresaId, a.cliente);
    const itens = a.itens.map((i) => ({ tipo: i.tipo, descricao: i.descricao, unidade: i.unidade, quantidade: i.quantidade, valorUnitario: i.valor_unitario }));
    const totais = totaisDoOrcamento(itens, a.desconto);
    if (totais.total <= 0) throw new PedidoIncompleto("O total precisa ser maior que zero. Pergunte os valores.");
    const validade = maisDias(ctx.hoje, a.validade_dias);
    const resumo = [
      `Criar orçamento para *${cliente.nomeFantasia || cliente.razaoSocial}*:`,
      `• ${a.titulo}`,
      ...a.itens.map((i) => `  - ${i.quantidade} ${i.unidade ?? ""} ${i.descricao} · ${real(i.valor_unitario)}`.replace("  ", " ").replace(/ {2,}/g, " ")),
      ...(a.desconto > 0 ? [`Desconto: ${real(a.desconto)}`] : []),
      `*Total: ${real(totais.total)}*`,
      `Validade: ${dia(validade)}${a.prazo ? ` · Prazo: ${a.prazo}` : ""}`,
      ...(a.condicoes ? [`Condições: ${a.condicoes}`] : []),
      "",
      CONFIRMA,
    ];
    const dados = { clienteId: cliente.id, titulo: a.titulo, data: ctx.hoje, validadeAte: validade, endereco: a.endereco, itens, desconto: a.desconto, condicoes: a.condicoes, prazo: a.prazo, observacao: a.observacao };
    return { proposta: { resumo: resumo.join("\n"), dados } };
  },
  async efetivar(ctx, bruto) {
    const d = dadosNovoOrcamento.parse(bruto);
    const c = contexto(ctx);
    const { id } = await salvarOrcamento(c, d);
    const o = await obterOrcamento(c, id);
    return { texto: `Pronto! Orçamento nº ${o.numero} criado para ${o.clienteNome}: ${real(o.total)}. Quando o cliente aprovar, é só me dizer "aprova o orçamento ${o.numero}".`, registroId: id };
  },
});

// ---------------------------------------------------------------------------------------------------------------------
// Marcar como enviado / recusado / cancelado

const dadosResposta = z.object({ orcamentoId: z.string().uuid(), status: z.enum(["enviado", "recusado", "cancelado"]), motivo: z.string().max(300).optional() }).strict();
const ROTULO_STATUS = { enviado: "marcar como enviado ao cliente", recusado: "marcar como recusado", cancelado: "cancelar" } as const;

const responderOrcamentoFerramenta = ferramenta({
  nome: "responder_orcamento",
  descricao: "PROPÕE mudar a situação de um orçamento: enviado (já mandei ao cliente), recusado (o cliente não quis; motivo opcional) ou cancelado. Aprovar é com aprovar_orcamento. Isto só registra: não envia nada. O usuário confirma com SIM.",
  entrada: z.object({ orcamento: numero, status: z.enum(["enviado", "recusado", "cancelado"]), motivo: z.string().trim().max(300).optional() }).strict(),
  modulos: ["orcamentos"],
  async executar(ctx, a) {
    const c = contexto(ctx);
    const o = await orcamentoPeloNumero(c.empresaId, a.orcamento);
    if (o.status === a.status) throw new PedidoIncompleto(`O orçamento nº ${o.numero} já está como ${a.status}. Diga isso.`);
    return {
      proposta: {
        resumo: `Orçamento nº ${o.numero} (${o.clienteNome}, ${real(o.total)}): ${ROTULO_STATUS[a.status]}?${a.motivo ? `\nMotivo: ${a.motivo}` : ""}\n${CONFIRMA}`,
        dados: { orcamentoId: o.id, status: a.status, motivo: a.motivo },
      },
    };
  },
  async efetivar(ctx, bruto) {
    const d = dadosResposta.parse(bruto);
    const o = await responderOrcamento(contexto(ctx), d.orcamentoId, d.status, d.motivo);
    return { texto: `Pronto! Orçamento nº ${o.numero} agora está como ${d.status}.`, registroId: d.orcamentoId };
  },
});

// ---------------------------------------------------------------------------------------------------------------------
// Aprovar: cria (ou usa) o projeto e lança as parcelas a receber

const dadosAprovacao = z
  .object({
    orcamentoId: z.string().uuid(),
    projeto: z.union([z.object({ nome: z.string().min(2).max(120) }).strict(), z.object({ obraId: z.string().uuid() }).strict()]),
    parcelas: z.array(z.object({ valor: z.number().positive(), dataVencimento: data }).strict()).min(1).max(60),
  })
  .strict();

/** Divide o total em parcelas iguais em centavos; a diferença fica na última. Vencimentos mensais a partir do primeiro. */
function dividir(totalCentavos: number, n: number, primeiro: string): { valor: number; dataVencimento: string }[] {
  const base = Math.floor(totalCentavos / n);
  const [ano, mes, diaDoMes] = primeiro.split("-").map(Number) as [number, number, number];
  return Array.from({ length: n }, (_, i) => {
    const alvo = new Date(Date.UTC(ano, mes - 1 + i, 1));
    const ultimo = new Date(Date.UTC(alvo.getUTCFullYear(), alvo.getUTCMonth() + 1, 0)).getUTCDate();
    alvo.setUTCDate(Math.min(diaDoMes, ultimo));
    return { valor: deCentavos(i === n - 1 ? totalCentavos - base * (n - 1) : base), dataVencimento: alvo.toISOString().slice(0, 10) };
  });
}

const enviarOrcamentoPdf = ferramenta({
  nome: "enviar_orcamento_pdf",
  descricao: "Manda o PDF de um orçamento aqui nesta conversa, para quem pediu (não vai para o cliente; a pessoa encaminha). Não altera o orçamento. Sem número dito, use o orçamento de que estavam falando.",
  entrada: z.object({ orcamento: numero }).strict(),
  modulos: ["orcamentos"],
  async executar(ctx, a) {
    const c = contexto(ctx, false);
    const o = await obterOrcamento(c, (await orcamentoPeloNumero(c.empresaId, a.orcamento)).id);
    return {
      arquivo: { nome: nomeDoPdf(o), mimetype: "application/pdf", base64: orcamentoEmPdf(o).toString("base64") },
      dados: { enviar_ao_usuario_exatamente: `Aí está o PDF do orçamento nº ${o.numero} (${o.clienteNome}, ${real(o.total)}). É só encaminhar ao cliente.${o.status === "rascunho" ? ' Depois de enviar, me diga "enviei o orçamento" para eu marcar.' : ""}` },
      registroId: o.id,
    };
  },
});

const aprovarOrcamentoFerramenta = ferramenta({
  nome: "aprovar_orcamento",
  descricao:
    "PROPÕE aprovar um orçamento: cria um projeto novo (informe projeto_novo) ou soma a um projeto existente (projeto_existente) e lança as parcelas a receber do cliente. Parcelas iguais, uma por mês a partir do primeiro_vencimento. Precisa saber o projeto e o vencimento; se a pessoa não disser, pergunte. O usuário confirma com SIM.",
  entrada: z
    .object({
      orcamento: numero,
      projeto_novo: z.string().trim().min(2).max(120).optional().describe("Nome do projeto a criar"),
      projeto_existente: z.string().trim().min(1).max(120).optional().describe("Projeto em andamento que recebe o valor (aditivo)"),
      parcelas: z.number().int().min(1).max(60).default(1),
      primeiro_vencimento: data,
    })
    .strict()
    .refine((a) => !!a.projeto_novo !== !!a.projeto_existente, "informe projeto_novo OU projeto_existente"),
  modulos: ["orcamentos"],
  async executar(ctx, a) {
    const c = contexto(ctx);
    const o = await orcamentoPeloNumero(c.empresaId, a.orcamento);
    if (o.status !== "rascunho" && o.status !== "enviado") throw new PedidoIncompleto(`O orçamento nº ${o.numero} já está como ${o.status}: não dá para aprovar. Diga isso.`);
    let projeto: { nome: string } | { obraId: string };
    let nomeProjeto: string;
    if (a.projeto_existente) {
      const obras = await prisma.obra.findMany({ where: { empresaId: c.empresaId, ehDeposito: false, status: { not: "concluida" } }, select: { id: true, nome: true }, take: 200 });
      const alvo = normalizarBusca(a.projeto_existente);
      const iguais = obras.filter((x) => normalizarBusca(x.nome) === alvo);
      const achadas = iguais.length > 0 ? iguais : obras.filter((x) => normalizarBusca(x.nome).includes(alvo));
      if (achadas.length !== 1) throw new PedidoIncompleto(`Não achei um único projeto "${a.projeto_existente}". Pergunte qual: ${(achadas.length > 1 ? achadas : obras).slice(0, 10).map((x) => x.nome).join("; ") || "nenhum em andamento (pode criar um novo)"}.`);
      projeto = { obraId: achadas[0]!.id };
      nomeProjeto = `${achadas[0]!.nome} (o valor soma ao orçamento dele)`;
    } else {
      projeto = { nome: a.projeto_novo! };
      nomeProjeto = `${a.projeto_novo} (projeto novo)`;
    }
    const parcelas = dividir(paraCentavos(o.total), a.parcelas, a.primeiro_vencimento);
    const resumo = [
      `Aprovar o orçamento nº ${o.numero} (${o.clienteNome}, ${real(o.total)}):`,
      `• Projeto: ${nomeProjeto}`,
      ...parcelas.map((p, i) => `• ${parcelas.length > 1 ? `Parcela ${i + 1}/${parcelas.length}` : "A receber"}: ${real(p.valor)} em ${dia(p.dataVencimento)}`),
      "",
      CONFIRMA,
    ];
    return { proposta: { resumo: resumo.join("\n"), dados: { orcamentoId: o.id, projeto, parcelas } } };
  },
  async efetivar(ctx, bruto) {
    const d = dadosAprovacao.parse(bruto);
    const o = await aprovarOrcamento(contexto(ctx), d.orcamentoId, { projeto: d.projeto, parcelas: d.parcelas });
    return { texto: `Pronto! Orçamento nº ${o.numero} aprovado. O projeto está em andamento e ${d.parcelas.length === 1 ? "a conta a receber foi lançada" : `as ${d.parcelas.length} parcelas a receber foram lançadas`}.`, registroId: d.orcamentoId };
  },
});

// ---------------------------------------------------------------------------------------------------------------------
// Nota de serviço (NFS-e Nacional, pela Focus NFe)

const dadosNota = z
  .object({
    id: z.string().uuid(),
    clienteId: z.string().uuid(),
    orcamentoId: z.string().uuid().optional(),
    dataCompetencia: data,
    descricao: z.string().min(10).max(1000),
    codigoServico: z.string().regex(/^\d{6}$/),
    valor: z.number().positive(),
    issRetido: z.boolean(),
    percentualTributos: z.number().nullable().optional(),
  })
  .strict();

function textoDaNota(n: NotaResumo): string {
  if (n.status === "autorizada") return `Nota ${n.numero ? `nº ${n.numero} ` : ""}autorizada para ${n.cliente}: ${real(n.valor)}.${n.urlPdf ? `\nPDF da nota: ${n.urlPdf}` : ""}${n.teste ? "\n(Ambiente de teste: sem valor fiscal.)" : ""}`;
  if (n.status === "cancelada") return `Nota ${n.numero ? `nº ${n.numero} ` : ""}de ${n.cliente} (${real(n.valor)}) cancelada.`;
  if (n.status === "rejeitada") return `A nota de ${n.cliente} (${real(n.valor)}) foi rejeitada: ${n.mensagem ?? "sem detalhe do emissor"}.`;
  return `A nota de ${n.cliente} (${real(n.valor)}) foi enviada e está ${n.status === "processando" ? "sendo processada" : "sem confirmação ainda"}. Peça "consultar a nota" em alguns instantes.`;
}

const emitirNotaServico = ferramenta({
  nome: "emitir_nota_servico",
  descricao:
    "PROPÕE emitir uma nota fiscal de serviço (NFS-e) para um cliente cadastrado. Precisa do cliente, da descrição do serviço (mín. 10 letras) e do valor; o código de tributação repete o da última nota (se não houver, pergunte os 6 números). Pode ser a partir de um orçamento (informe orcamento: o cliente, a descrição e o valor vêm dele). A data do serviço é hoje, salvo se a pessoa disser. O usuário confirma com SIM.",
  entrada: z
    .object({
      orcamento: numero.optional().describe("Número do orçamento de origem"),
      cliente: z.string().trim().min(1).max(120).optional().describe("Nome ou CPF/CNPJ; dispensável com orçamento"),
      descricao: z.string().trim().min(10).max(1000).optional(),
      valor: z.number().positive().max(100_000_000).optional(),
      codigo_servico: z.string().regex(/^\d{6}$/).optional().describe("Código de tributação nacional, 6 números"),
      iss_retido: z.boolean().default(false),
      data_servico: data.optional(),
    })
    .strict(),
  modulos: ["notas_fiscais"],
  async executar(ctx, a) {
    const c = contexto(ctx);
    const opcoes = await opcoesDaNota(c.empresaId);
    if (opcoes.pendencias.length > 0) throw new PedidoIncompleto(`Ainda não dá para emitir: ${opcoes.pendencias.join(" ")} Diga isso à pessoa.`);

    const orc = a.orcamento ? await prisma.orcamento.findFirst({ where: { empresaId: c.empresaId, numero: a.orcamento }, select: { id: true, clienteId: true, titulo: true, totalCentavos: true } }) : null;
    if (a.orcamento && !orc) throw new PedidoIncompleto(`Não há orçamento nº ${a.orcamento}.`);
    const cliente = orc ? await prisma.cliente.findFirstOrThrow({ where: { id: orc.clienteId, empresaId: c.empresaId }, select: { id: true, razaoSocial: true, documento: true } }) : a.cliente ? await clientePeloNome(c.empresaId, a.cliente) : null;
    if (!cliente) throw new PedidoIncompleto("Para qual cliente é a nota? Pergunte.");
    const descricao = a.descricao ?? (orc ? orc.titulo.padEnd(10, ".") : undefined);
    if (!descricao) throw new PedidoIncompleto("Qual é a descrição do serviço na nota (mín. 10 letras)? Pergunte.");
    const valor = a.valor ?? (orc ? deCentavos(orc.totalCentavos) : undefined);
    if (!valor) throw new PedidoIncompleto("Qual é o valor da nota? Pergunte.");
    const codigo = a.codigo_servico ?? opcoes.padrao.codigoServico;
    if (!/^\d{6}$/.test(codigo)) throw new PedidoIncompleto("Qual é o código de tributação nacional do serviço (6 números)? Ele é o que o contador usa; pergunte.");
    const competencia = a.data_servico ?? ctx.hoje;
    if (competencia > ctx.hoje) throw new PedidoIncompleto("A data do serviço não pode ser no futuro. Pergunte a data.");

    const resumo = [
      `Emitir nota de serviço${opcoes.teste ? " (*ambiente de teste*, sem valor fiscal)" : ""}:`,
      `• Cliente: ${cliente.razaoSocial} (${cliente.documento})`,
      `• Serviço: ${descricao}`,
      `• Valor: ${real(valor)}`,
      `• Código de tributação: ${codigo}${a.codigo_servico ? "" : " (o da última nota)"}`,
      `• Data do serviço: ${dia(competencia)}${a.iss_retido ? " · ISS retido" : ""}`,
      "",
      "Nota emitida não se apaga: só dá para cancelar depois, com justificativa.",
      CONFIRMA,
    ];
    return {
      proposta: {
        resumo: resumo.join("\n"),
        dados: { id: randomUUID(), clienteId: cliente.id, orcamentoId: orc?.id, dataCompetencia: competencia, descricao, codigoServico: codigo, valor, issRetido: a.iss_retido, percentualTributos: opcoes.padrao.percentualTributos },
      },
    };
  },
  async efetivar(ctx, bruto) {
    const d = dadosNota.parse(bruto);
    const c = contexto(ctx);
    const nota = await emitirNota({ empresaId: c.empresaId, nome: c.nome }, d);
    return { texto: textoDaNota(nota), registroId: nota.id };
  },
});

const consultarNotaServico = ferramenta({
  nome: "consultar_nota_servico",
  descricao: "Pergunta ao emissor como está uma nota de serviço (processando, autorizada, rejeitada) e atualiza. Sem número, a mais recente ainda não concluída, ou a última emitida.",
  entrada: z.object({ nota: numero.optional().describe("Número da nota, se a pessoa disser") }).strict(),
  modulos: ["notas_fiscais"],
  async executar(ctx, a) {
    const c = contexto(ctx, false);
    const nota = await prisma.notaServico.findFirst({
      where: { empresaId: c.empresaId, ...(a.nota ? { numero: String(a.nota) } : {}) },
      orderBy: [{ criadoEm: "desc" }],
      select: { id: true, status: true },
    });
    if (!nota) throw new PedidoIncompleto("Não há nota emitida. Diga isso.");
    const pendente = a.nota ? nota : ((await prisma.notaServico.findFirst({ where: { empresaId: c.empresaId, status: { in: ["processando", "incerta"] } }, orderBy: { criadoEm: "desc" }, select: { id: true, status: true } })) ?? nota);
    const atual = await atualizarNota({ empresaId: c.empresaId, nome: c.nome }, pendente.id);
    return { dados: { enviar_ao_usuario_exatamente: textoDaNota(atual) } };
  },
});

const dadosCancelamentoNota = z.object({ notaId: z.string().uuid(), justificativa: z.string().min(15).max(255) }).strict();

const cancelarNotaServico = ferramenta({
  nome: "cancelar_nota_servico",
  descricao: "PROPÕE cancelar uma nota de serviço autorizada. Precisa da justificativa (15 a 255 letras) dita pela pessoa; sem número, a última autorizada. O usuário confirma com SIM.",
  entrada: z.object({ nota: numero.optional(), justificativa: z.string().trim().min(15).max(255) }).strict(),
  modulos: ["notas_fiscais"],
  async executar(ctx, a) {
    const c = contexto(ctx);
    const nota = await prisma.notaServico.findFirst({
      where: { empresaId: c.empresaId, status: "autorizada", ...(a.nota ? { numero: String(a.nota) } : {}) },
      orderBy: { criadoEm: "desc" },
      select: { id: true, numero: true, valorCentavos: true, cliente: { select: { razaoSocial: true } } },
    });
    if (!nota) throw new PedidoIncompleto("Não há nota autorizada para cancelar. Diga isso.");
    return {
      proposta: {
        resumo: `Cancelar a nota ${nota.numero ? `nº ${nota.numero} ` : ""}de ${nota.cliente.razaoSocial} (${real(deCentavos(nota.valorCentavos))})?\nJustificativa: ${a.justificativa}\nO cancelamento vai ao emissor e não se desfaz.\n${CONFIRMA}`,
        dados: { notaId: nota.id, justificativa: a.justificativa },
      },
    };
  },
  async efetivar(ctx, bruto) {
    const d = dadosCancelamentoNota.parse(bruto);
    const c = contexto(ctx);
    return { texto: textoDaNota(await cancelarNota({ empresaId: c.empresaId, nome: c.nome }, d.notaId, d.justificativa)), registroId: d.notaId };
  },
});

export const FERRAMENTAS_DE_SERVICO: Ferramenta[] = [criarOrcamento, responderOrcamentoFerramenta, enviarOrcamentoPdf, aprovarOrcamentoFerramenta, emitirNotaServico, consultarNotaServico, cancelarNotaServico] as unknown as Ferramenta[];
