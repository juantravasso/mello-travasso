import "server-only";
import { z } from "zod";
import { buscarProdutos, rotuloDoProduto } from "@/lib/estoque/buscaProduto";
import { prisma } from "@/lib/prisma";
import { ACESSO, MODULOS_DE_GESTAO, temAlgumModulo } from "@/lib/auth/modulos";
import { estaVencido } from "@/lib/erp/orcamento";
import { HORA_RESUMO_DIARIO } from "@/lib/whatsapp/resumoDiario";
import { calcularResumoFinanceiro, margemDoProjeto } from "@/lib/resumoFinanceiro";
import type { ContaFinanceira, Obra } from "@/types";
import * as contas from "../contasCore.server";
import { listarOrcamentos } from "../orcamentosCore.server";
import { resultadoDoPeriodo } from "../financeiroCore.server";
import { listarNotas } from "../notaServicoCore.server";
import { desempenhoDoUsuario } from "../relatoriosCore.server";
import { custosTransferidosPorProjeto } from "../depositoCore.server";
import { definirResumoDiario } from "../whatsappCore.server";
import { citar, data, ferramenta, PedidoIncompleto, type Ferramenta } from "./ferramentas.server";
import { deCentavosOpcional } from "@/lib/centavos";

// Consultas de gestão pelo assistente: quem deve à empresa, margem dos projetos e estoque. Só leitura, pelas mesmas
// regras e cálculos das telas (resumo do projeto = calcularResumoFinanceiro; material do Depósito = o mesmo custo
// transferido que o painel usa).

const LER_CONTAS = [...ACESSO.contasPagarLer, ...ACESSO.contasReceberLer] as const;
const arred = (v: number) => Math.round(v * 100) / 100;
const semAcento = (t: string) =>
  t
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .trim();
const diasEntre = (de: string, ate: string) => Math.round((Date.parse(`${ate}T12:00:00Z`) - Date.parse(`${de}T12:00:00Z`)) / 86_400_000);

// ---------------------------------------------------------------------------------------------------------------------

const quemMeDeve = ferramenta({
  nome: "quem_me_deve",
  descricao:
    "Quem deve dinheiro à empresa: contas a receber em aberto agrupadas por cliente, do maior atraso para o menor, com total, quanto já está atrasado e há quantos dias. " +
    "Use para: quem me deve, quem está atrasado comigo, quanto tenho para receber de cada cliente. Para ver as contas de um cliente, use listar_contas com busca.",
  entrada: z.object({ so_atrasados: z.boolean().default(false).describe("true: só quem já está atrasado") }).strict(),
  modulos: ACESSO.contasReceberLer,
  async executar(ctx, a) {
    const abertas = await contas.listarContas(ctx.contas, { tipo: "receber", status: "em_aberto", limite: 500 });
    const grupos = new Map<string, { total: number; atrasado: number; quantidade: number; maisAntiga: ContaFinanceira }>();
    for (const c of abertas) {
      const chave = semAcento(c.favorecidoOuCliente);
      const g = grupos.get(chave) ?? { total: 0, atrasado: 0, quantidade: 0, maisAntiga: c };
      g.total += c.valor;
      g.quantidade++;
      if (c.dataVencimento < ctx.hoje) g.atrasado += c.valor;
      if (c.dataVencimento < g.maisAntiga.dataVencimento) g.maisAntiga = c;
      grupos.set(chave, g);
    }
    const lista = [...grupos.values()]
      .filter((g) => !a.so_atrasados || g.atrasado > 0)
      .sort((x, y) => y.atrasado - x.atrasado || y.total - x.total);
    const mostrados = lista.slice(0, 10);
    return {
      dados: {
        clientes: lista.length,
        totalAReceber: arred(lista.reduce((s, g) => s + g.total, 0)),
        totalAtrasado: arred(lista.reduce((s, g) => s + g.atrasado, 0)),
        maisDe500Contas: abertas.length >= 500,
        mostrando: mostrados.length,
        porCliente: mostrados.map((g) => ({
          cliente: g.maisAntiga.favorecidoOuCliente.trim(),
          total: arred(g.total),
          atrasado: arred(g.atrasado),
          contas: g.quantidade,
          vencimentoMaisAntigo: g.maisAntiga.dataVencimento,
          diasDeAtraso: g.maisAntiga.dataVencimento < ctx.hoje ? diasEntre(g.maisAntiga.dataVencimento, ctx.hoje) : 0,
        })),
      },
      citadas: mostrados.map((g) => citar(g.maisAntiga)),
    };
  },
});

// ---------------------------------------------------------------------------------------------------------------------

type ObraBasica = { id: string; nome: string; cliente: string; status: string; orcamentoPrevistoCentavos: bigint | null };

async function resumoDoProjeto(ctx: Parameters<Ferramenta["executar"]>[0], obra: ObraBasica, materiais: Record<string, number> | null) {
  const lista = await contas.listarContas(ctx.contas, { obraId: obra.id, limite: 500 });
  const orcamento = deCentavosOpcional(obra.orcamentoPrevistoCentavos);
  const paraCalculo = { id: obra.id, orcamentoPrevisto: orcamento } as Obra;
  const r = calcularResumoFinanceiro(paraCalculo, lista, materiais?.[obra.id] ?? 0);
  return {
    projeto: obra.nome,
    cliente: obra.cliente,
    status: obra.status,
    orcamento: orcamento ?? null,
    recebido: arred(r.totalRecebido),
    aReceber: arred(r.totalAReceber),
    pago: arred(r.totalPago),
    aPagar: arred(r.totalEmAberto),
    materialDoEstoque: materiais ? arred(r.totalMateriaisDoDeposito) : null,
    ...margemDoProjeto(r),
    maisDe500Contas: lista.length >= 500,
  };
}

const margemProjeto = ferramenta({
  nome: "margem_projeto",
  descricao:
    "Resultado financeiro de um projeto (obra): recebido, a receber, pago, a pagar, material tirado do estoque, margem realizada (recebido − custo já realizado), margem prevista (contando o que falta pagar e receber) e quanto do orçamento já foi usado. " +
    "Sem projeto: os projetos em andamento, do pior para o melhor resultado. É a conta dos lançamentos no Elo, não contabilidade: impostos e custos não lançados não entram.",
  entrada: z.object({ projeto: z.string().trim().min(2).max(120).optional().describe("Nome do projeto ou do cliente") }).strict(),
  modulos: LER_CONTAS,
  async executar(ctx, a) {
    // Margem precisa dos dois lados; quem só vê um tipo de conta recebe o aviso junto.
    const veTudo = temAlgumModulo(ctx.contas, ACESSO.contasPagarLer) && temAlgumModulo(ctx.contas, ACESSO.contasReceberLer);
    const materiais = temAlgumModulo(ctx.contas, ACESSO.transferenciasLer) ? await custosTransferidosPorProjeto(ctx.contas.empresaId) : null;
    const obras = await prisma.obra.findMany({
      where: { empresaId: ctx.contas.empresaId, ehDeposito: false },
      select: { id: true, nome: true, cliente: true, status: true, orcamentoPrevistoCentavos: true },
      orderBy: { atualizadoEm: "desc" },
      take: 300,
    });
    const aviso = veTudo ? null : "Este usuário não vê contas a pagar e a receber ao mesmo tempo: a margem fica incompleta. Diga isso.";
    if (a.projeto) {
      const n = semAcento(a.projeto);
      const exatos = obras.filter((o) => semAcento(o.nome) === n);
      const achados = exatos.length > 0 ? exatos : obras.filter((o) => semAcento(o.nome).includes(n) || semAcento(o.cliente).includes(n));
      if (achados.length === 0) throw new PedidoIncompleto(`Nenhum projeto com "${a.projeto}". Projetos: ${obras.slice(0, 10).map((o) => o.nome).join("; ")}.`);
      if (achados.length > 1) throw new PedidoIncompleto(`Mais de um projeto combina com "${a.projeto}". Pergunte qual: ${achados.slice(0, 10).map((o) => o.nome).join("; ")}.`);
      return { dados: { ...(await resumoDoProjeto(ctx, achados[0], materiais)), aviso } };
    }
    const ativos = obras.filter((o) => o.status === "em_andamento").slice(0, 15);
    if (ativos.length === 0) return { dados: { projetos: [], aviso: "Nenhum projeto em andamento." } };
    const resumos = await Promise.all(ativos.map((o) => resumoDoProjeto(ctx, o, materiais)));
    resumos.sort((x, y) => x.margemPrevista - y.margemPrevista);
    return { dados: { emAndamento: obras.filter((o) => o.status === "em_andamento").length, mostrando: resumos.length, projetos: resumos, aviso } };
  },
});

// ---------------------------------------------------------------------------------------------------------------------

const consultarEstoque = ferramenta({
  nome: "consultar_estoque",
  descricao:
    "Saldo de produtos no estoque: total e por local (Depósito e cada projeto), unidade, custo médio, preço de venda e estoque mínimo. Use para: quanto tenho de cimento, onde está o material, o que está acabando (abaixo_do_minimo). Só consulta.",
  entrada: z
    .object({
      busca: z.string().trim().min(2).max(80).optional().describe("O que o usuário disse do produto: parte do nome, marca, tamanho ou SKU"),
      abaixo_do_minimo: z.boolean().default(false).describe("true: só os produtos abaixo do estoque mínimo"),
    })
    .strict()
    .refine((a) => a.busca || a.abaixo_do_minimo, "informe busca ou abaixo_do_minimo"),
  modulos: ACESSO.estoque,
  async executar(ctx, a) {
    const empresaId = ctx.contas.empresaId;
    const produtos = await prisma.produto.findMany({
      where: {
        empresaId,
        // Desativado só aparece se ainda tiver saldo.
        OR: [{ ativo: true }, { saldos: { some: { quantidade: { not: 0 } } } }],
        ...(a.abaixo_do_minimo ? { estoqueMinimo: { not: null } } : {}),
      },
      select: { id: true, nome: true, marca: true, referencia: true, sku: true, codigoBarras: true, codigosBarrasExtras: true, unidade: true, custoMedio: true, precoVendaCentavos: true, estoqueMinimo: true, saldos: { where: { quantidade: { not: 0 } }, select: { quantidade: true, obra: { select: { nome: true, ehDeposito: true } } } } },
      orderBy: { nome: "asc" },
      take: 5000,
    });
    const busca = a.busca ? buscarProdutos(a.busca, produtos) : null;
    const linhas = (busca ? busca.achados : produtos)
      .map((p) => {
        const total = p.saldos.reduce((s, x) => s + x.quantidade, 0);
        return {
          produto: rotuloDoProduto(p),
          unidade: p.unidade,
          saldoTotal: Math.round(total * 1000) / 1000,
          estoqueMinimo: p.estoqueMinimo,
          abaixoDoMinimo: p.estoqueMinimo !== null && total < p.estoqueMinimo,
          custoMedio: p.custoMedio !== null ? arred(p.custoMedio) : null,
          precoDeVenda: deCentavosOpcional(p.precoVendaCentavos) ?? null,
          porLocal: p.saldos.map((s) => ({ local: s.obra.nome, quantidade: s.quantidade })),
        };
      })
      .filter((l) => !a.abaixo_do_minimo || l.abaixoDoMinimo);
    const mostrados = linhas.slice(0, 15);
    return { dados: { encontrados: linhas.length, mostrando: mostrados.length, produtos: mostrados, ...(busca?.tipo === "parcial" ? { aviso: "Nenhum tem tudo o que foi dito; estes são os parecidos." } : {}) } };
  },
});

// ---------------------------------------------------------------------------------------------------------------------

const consultarOrcamentos = ferramenta({
  nome: "consultar_orcamentos",
  descricao:
    "Orçamentos de serviço feitos aos clientes: número, cliente, serviço, valor, validade e situação (rascunho, enviado, aprovado, recusado, cancelado). Use para: o orçamento da Ana foi aprovado?, quais orçamentos estão sem resposta (situacao enviado). Só consulta: criar, enviar e aprovar são pelo app.",
  entrada: z
    .object({
      busca: z.string().trim().min(1).max(80).optional().describe("Número do orçamento, nome do cliente ou parte do serviço"),
      situacao: z.enum(["rascunho", "enviado", "aprovado", "recusado", "cancelado"]).optional(),
    })
    .strict(),
  modulos: ["orcamentos"],
  async executar(ctx, a) {
    const todos = await listarOrcamentos({ empresaId: ctx.contas.empresaId, nome: "assistente" });
    const n = a.busca ? semAcento(a.busca) : "";
    const achados = todos
      .filter((o) => !a.situacao || o.status === a.situacao)
      .filter((o) => !n || (/^\d+$/.test(n) ? o.numero === Number(n) : semAcento(`${o.clienteNome} ${o.titulo}`).includes(n)));
    return {
      dados: {
        encontrados: achados.length,
        valorTotal: arred(achados.reduce((s, o) => s + o.total, 0)),
        orcamentos: achados.slice(0, 10).map((o) => ({ numero: o.numero, cliente: o.clienteNome, servico: o.titulo, valor: o.total, data: o.data, validade: o.validadeAte, situacao: o.status, vencidoSemResposta: estaVencido(o, ctx.hoje) })),
      },
    };
  },
});

// ---------------------------------------------------------------------------------------------------------------------

const resultadoDre = ferramenta({
  nome: "resultado_dre",
  descricao:
    "DRE (resultado) da empresa num período: receita líquida, lucro, margem e as linhas. Use para: qual foi o lucro do mês, quanto sobrou, como está o resultado. regime competencia (mês do lançamento, padrão) ou caixa (quando foi pago ou recebido). Para quanto entrou e saiu use resumo_financeiro.",
  entrada: z
    .object({
      de: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).describe("Primeiro dia, AAAA-MM-DD"),
      ate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).describe("Último dia, AAAA-MM-DD"),
      regime: z.enum(["competencia", "caixa"]).default("competencia"),
    })
    .strict()
    .refine((a) => a.de <= a.ate, "período inválido"),
  modulos: ["financeiro"],
  async executar(ctx, a) {
    const r = await resultadoDoPeriodo(ctx.contas.empresaId, a.de, a.ate, a.regime);
    return {
      dados: {
        regime: a.regime,
        receitaLiquida: r.dre.receitaLiquida / 100,
        lucroLiquido: r.dre.lucro / 100,
        margemPercentual: r.dre.margem,
        lucroDoPeriodoAnterior: r.anterior.lucro / 100,
        linhas: r.dre.linhas.map((l) => ({ nome: l.nome, valor: l.centavos / 100 })),
        aviso: r.dre.semClassificacao ? "Há lançamentos sem classificação no plano de contas. Diga isso." : null,
      },
    };
  },
});

// ---------------------------------------------------------------------------------------------------------------------

const consultarNotas = ferramenta({
  nome: "consultar_notas_fiscais",
  descricao:
    "Notas de serviço (NFS-e) já emitidas ou em envio. Use para: saiu a nota do cliente X, qual o número da nota, quanto foi emitido no mês. Só consulta: emitir e cancelar são pelo app.",
  entrada: z.object({ busca: z.string().trim().max(100).optional().describe("Nome do cliente ou número da nota") }).strict(),
  modulos: ["notas_fiscais"],
  async executar(ctx, a) {
    const termo = a.busca?.toLowerCase();
    const notas = (await listarNotas(ctx.contas.empresaId, 100)).filter((n) => !termo || n.cliente.toLowerCase().includes(termo) || n.numero === termo);
    return {
      dados: {
        encontradas: notas.length,
        notas: notas.slice(0, 15).map((n) => ({ numero: n.numero ?? null, cliente: n.cliente, valor: n.valor, data: n.data, situacao: n.status, deTeste: n.teste, motivo: n.mensagem ?? null, pdf: n.urlPdf ?? null })),
      },
    };
  },
});

// ---------------------------------------------------------------------------------------------------------------------

const desempenhoVendas = ferramenta({
  nome: "desempenho_vendas",
  descricao:
    "Quanto cada pessoa da equipe aprovou em orçamentos no período (para comissão e meta). Use para: quanto o João vendeu este mês, quem vendeu mais. Sem período = do dia 1º até hoje.",
  entrada: z.object({ de: data.optional(), ate: data.optional() }).strict(),
  // Lista vazia: só o responsável pela empresa (o dono passa por qualquer módulo).
  modulos: [],
  async executar(ctx, a) {
    const de = a.de ?? `${ctx.hoje.slice(0, 8)}01`;
    const ate = a.ate ?? ctx.hoje;
    const usuarios = await prisma.usuario.findMany({ where: { empresaId: ctx.contas.empresaId }, select: { id: true, nome: true } });
    const pessoas = await Promise.all(usuarios.map(async (u) => ({ nome: u.nome, d: await desempenhoDoUsuario(ctx.contas.empresaId, u.id, de, ate) })));
    return {
      dados: {
        periodo: { de, ate },
        pessoas: pessoas
          .map(({ nome, d }) => ({ nome, aprovados: d.aprovados, valorAprovado: arred(d.valorAprovado), emAberto: d.emAberto, valorEmAberto: arred(d.valorEmAberto), recusados: d.recusados }))
          .sort((x, y) => y.valorAprovado - x.valorAprovado),
      },
    };
  },
});

// ---------------------------------------------------------------------------------------------------------------------

const resumoDiario = ferramenta({
  nome: "resumo_diario",
  descricao: `Liga ou desliga o resumo do dia pelo WhatsApp (às ${HORA_RESUMO_DIARIO}h: o que vence hoje, atrasadas e agenda; dia sem nada não manda). Grava na hora: é preferência da própria pessoa. "parar resumo diário" desliga.`,
  entrada: z.object({ ativo: z.boolean() }).strict(),
  modulos: MODULOS_DE_GESTAO,
  async executar(ctx, a) {
    await definirResumoDiario(ctx.usuarioId, a.ativo);
    return { dados: { resumoDiario: a.ativo ? "ligado" : "desligado", hora: `${HORA_RESUMO_DIARIO}:00` } };
  },
});

export const FERRAMENTAS_DE_GESTAO: readonly Ferramenta[] = [quemMeDeve, margemProjeto, consultarEstoque, consultarOrcamentos, resultadoDre, consultarNotas, desempenhoVendas, resumoDiario] as readonly Ferramenta[];
