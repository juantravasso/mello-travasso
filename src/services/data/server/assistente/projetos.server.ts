import "server-only";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { ACESSO, temAlgumModulo } from "@/lib/auth/modulos";
import { nomesDasContas } from "../planoContas.server";
import { contaTocaDestino, valorDoDestino } from "@/lib/estoque/rateio";
import { calcularResumoFinanceiro, margemDoProjeto } from "@/lib/resumoFinanceiro";
import { textoResumoFinal } from "@/lib/whatsapp/resumoProjeto";
import type { Obra } from "@/types";
import * as contas from "../contasCore.server";
import { custosTransferidosPorProjeto, historicoDeTransferencias } from "../depositoCore.server";
import { ferramenta, PedidoIncompleto, real, type ContextoFerramenta, type Ferramenta } from "./ferramentas.server";
import { deCentavosOpcional, paraCentavosOpcional } from "@/lib/centavos";

// Criar e encerrar projetos pelo assistente. As duas são de ESCRITA: o sistema monta o resumo, a pessoa responde SIM.

const CONFIRMA = "Responda *SIM* para confirmar ou *NÃO* para cancelar.";
const semAcento = (t: string) =>
  t
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .trim();
const arred = (v: number) => Math.round(v * 100) / 100;

const dadosNovoProjeto = z.object({ nome: z.string().min(1).max(160), cliente: z.string().min(1).max(160), orcamento: z.number().positive().optional() }).strict();

const criarProjeto = ferramenta({
  nome: "criar_projeto",
  descricao: "Cadastra um projeto (obra) novo, em andamento, começando hoje. Use quando a pessoa pedir para criar/cadastrar um projeto ou obra. Precisa do nome; cliente e orçamento só se ela disser (não pergunte).",
  entrada: z
    .object({
      nome: z.string().trim().min(2).max(120).describe("Nome do projeto"),
      cliente: z.string().trim().min(2).max(160).optional(),
      orcamento: z.number().positive().max(1_000_000_000).optional().describe("Orçamento previsto em reais"),
    })
    .strict(),
  modulos: ACESSO.obrasEscrever,
  async executar(ctx, a) {
    const iguais = await prisma.obra.findMany({ where: { empresaId: ctx.contas.empresaId, ehDeposito: false, status: { not: "concluida" } }, select: { nome: true }, take: 500 });
    if (iguais.some((o) => semAcento(o.nome) === semAcento(a.nome))) throw new PedidoIncompleto(`Já existe um projeto ativo chamado "${a.nome}". Diga isso à pessoa.`);
    const dados = { nome: a.nome, cliente: a.cliente ?? "A definir", orcamento: a.orcamento };
    const linhas = [
      "Vou cadastrar o projeto:",
      `• Nome: ${dados.nome}`,
      `• Cliente: ${dados.cliente}`,
      ...(dados.orcamento ? [`• Orçamento: ${real(dados.orcamento)}`] : []),
      "",
      CONFIRMA,
    ];
    return { proposta: { resumo: linhas.join("\n"), dados } };
  },
  async efetivar(ctx, bruto) {
    const d = dadosNovoProjeto.parse(bruto);
    const agora = new Date().toISOString();
    const obra = await prisma.obra.create({
      data: { empresaId: ctx.contas.empresaId, nome: d.nome, cliente: d.cliente, status: "em_andamento", dataInicio: ctx.hoje, orcamentoPrevistoCentavos: paraCentavosOpcional(d.orcamento), criadoEm: agora, atualizadoEm: agora },
      select: { id: true },
    });
    return { texto: `Pronto! Projeto *${d.nome}* cadastrado. Já pode lançar gastos e receitas nele.`, registroId: obra.id };
  },
});

/** Contas que têm parte neste projeto, inclusive notas divididas entre vários destinos (a mesma lista da tela do projeto). */
async function contasDoProjeto(ctx: ContextoFerramenta, obraId: string) {
  return (await contas.listarContas(ctx.contas, { obraId, limite: 500 })).filter((c) => contaTocaDestino(c, obraId));
}

async function resumoDoEncerramento(ctx: ContextoFerramenta, obraId: string): Promise<string> {
  const empresaId = ctx.contas.empresaId;
  const obra = await prisma.obra.findFirstOrThrow({ where: { id: obraId, empresaId } });
  const lista = await contasDoProjeto(ctx, obraId);
  const veMateriais = temAlgumModulo(ctx.contas, ACESSO.transferenciasLer);
  const materiais = veMateriais ? ((await custosTransferidosPorProjeto(empresaId))[obraId] ?? 0) : 0;
  const r = calcularResumoFinanceiro({ id: obra.id, orcamentoPrevisto: deCentavosOpcional(obra.orcamentoPrevistoCentavos) } as Obra, lista, materiais);
  const m = margemDoProjeto(r);

  const nomeDaConta = await nomesDasContas(empresaId, "pagar");
  // Compra de mercadoria não leva categoria: os itens ficam na primeira parcela, e as outras são do mesmo parcelamento.
  const deCompra = await prisma.contaFinanceira.findMany({ where: { empresaId, itensProduto: { some: {} } }, select: { id: true, parcelamentoId: true } });
  const compras = new Set(deCompra.flatMap((c) => [c.id, ...(c.parcelamentoId ? [c.parcelamentoId] : [])]));
  const porCategoria = new Map<string, number>();
  for (const c of lista) {
    if (c.tipo !== "pagar" || c.status === "cancelada") continue;
    const nome = c.categoria ? nomeDaConta(c.categoria) : compras.has(c.id) || (c.parcelamentoId && compras.has(c.parcelamentoId)) ? "Compra de material" : "Sem categoria";
    porCategoria.set(nome, (porCategoria.get(nome) ?? 0) + valorDoDestino(c, obraId));
  }
  const porProduto = new Map<string, { quantidade: number; unidade: string; custo: number }>();
  for (const t of veMateriais ? await historicoDeTransferencias(empresaId, { obraId }, 1000) : []) {
    const sinal = t.sentido === "devolucao" ? -1 : 1;
    const p = porProduto.get(t.produtoNome) ?? { quantidade: 0, unidade: t.unidade ?? "un", custo: 0 };
    p.quantidade += sinal * t.quantidade;
    p.custo += sinal * t.custo;
    porProduto.set(t.produtoNome, p);
  }

  return textoResumoFinal({
    nome: obra.nome,
    cliente: obra.cliente,
    dataInicio: obra.dataInicio,
    dataFim: obra.dataFim ?? ctx.hoje,
    orcamento: deCentavosOpcional(obra.orcamentoPrevistoCentavos) ?? null,
    recebido: arred(r.totalRecebido),
    aReceber: arred(r.totalAReceber),
    pago: arred(r.totalPago),
    aPagar: arred(r.totalEmAberto),
    materiais: arred(materiais),
    custoRealizado: arred(m.custoRealizado),
    lucroRealizado: arred(m.margemRealizada),
    lucroPrevisto: arred(m.margemPrevista),
    margemPrevistaPercentual: m.margemPrevistaPercentual,
    categorias: [...porCategoria.entries()].map(([nome, valor]) => ({ nome, valor: arred(valor) })).sort((a, b) => b.valor - a.valor),
    produtos: [...porProduto.entries()]
      .map(([nome, p]) => ({ nome, unidade: p.unidade, quantidade: Math.round(p.quantidade * 1000) / 1000, custo: arred(p.custo) }))
      .filter((p) => p.quantidade !== 0)
      .sort((a, b) => b.custo - a.custo),
    incompleto: !(temAlgumModulo(ctx.contas, ACESSO.contasPagarLer) && temAlgumModulo(ctx.contas, ACESSO.contasReceberLer)),
  });
}

const encerrarProjeto = ferramenta({
  nome: "encerrar_projeto",
  descricao:
    "Encerra (finaliza, conclui) um projeto em andamento e devolve o resumo completo: recebido, gastos, lucro, categorias e materiais. Use quando a pessoa disser que a obra/projeto acabou ou pedir para finalizar. Sem nome: o sistema lista os projetos.",
  entrada: z.object({ projeto: z.string().trim().min(2).max(120).optional().describe("Nome do projeto") }).strict(),
  modulos: ACESSO.obrasEscrever,
  async executar(ctx, a) {
    const ativos = await prisma.obra.findMany({
      where: { empresaId: ctx.contas.empresaId, ehDeposito: false, status: { not: "concluida" } },
      select: { id: true, nome: true, cliente: true },
      orderBy: { atualizadoEm: "desc" },
      take: 200,
    });
    const opcoes = (lista: typeof ativos) => lista.slice(0, 10).map((o) => o.nome).join("; ");
    if (ativos.length === 0) throw new PedidoIncompleto("Não há projeto em andamento para encerrar. Diga isso à pessoa.");
    if (!a.projeto) throw new PedidoIncompleto(`Pergunte qual projeto encerrar. Em andamento: ${opcoes(ativos)}.`);
    const n = semAcento(a.projeto);
    const exatos = ativos.filter((o) => semAcento(o.nome) === n);
    const achados = exatos.length > 0 ? exatos : ativos.filter((o) => semAcento(o.nome).includes(n) || semAcento(o.cliente).includes(n));
    if (achados.length !== 1) throw new PedidoIncompleto(`${achados.length === 0 ? "Nenhum projeto em andamento" : "Mais de um projeto"} com "${a.projeto}". Pergunte qual: ${opcoes(achados.length ? achados : ativos)}.`);
    const obra = achados[0];
    const abertas = (await contasDoProjeto(ctx, obra.id)).filter((c) => c.status === "em_aberto");
    const pendencias = (["pagar", "receber"] as const).flatMap((tipo) => {
      const doTipo = abertas.filter((c) => c.tipo === tipo);
      const total = arred(doTipo.reduce((s, c) => s + valorDoDestino(c, obra.id), 0));
      return doTipo.length > 0 ? [`• ${doTipo.length} conta(s) a ${tipo} em aberto (${real(total)})`] : [];
    });
    const linhas = [
      `Vou encerrar o projeto *${obra.nome}* (${obra.cliente}).`,
      ...(pendencias.length > 0 ? ["", "Atenção, ainda há:", ...pendencias, "Encerrar não paga nem cancela nada: elas continuam valendo."] : []),
      "",
      "Depois do SIM eu envio o resumo completo.",
      CONFIRMA,
    ];
    return { proposta: { resumo: linhas.join("\n"), dados: { obraId: obra.id } } };
  },
  async efetivar(ctx, bruto) {
    const { obraId } = z.object({ obraId: z.string().uuid() }).strict().parse(bruto);
    const r = await prisma.obra.updateMany({
      where: { id: obraId, empresaId: ctx.contas.empresaId, ehDeposito: false, status: { not: "concluida" } },
      data: { status: "concluida", dataFim: ctx.hoje, atualizadoEm: new Date().toISOString() },
    });
    if (r.count === 0) return { texto: "Esse projeto já estava encerrado. Nada mudou." };
    return { texto: await resumoDoEncerramento(ctx, obraId), registroId: obraId };
  },
});

export const FERRAMENTAS_DE_PROJETO: readonly Ferramenta[] = [criarProjeto, encerrarProjeto] as readonly Ferramenta[];
