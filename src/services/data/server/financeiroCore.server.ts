import "server-only";
import { prisma } from "@/lib/prisma";
import { deCentavosOpcional, paraCentavos } from "@/lib/centavos";
import type { Obra } from "@/types";
import { saldoDaConta } from "@/lib/erp/bancos";
import { lancamentosDaConta, montarDre, montarFluxo, type ContaDoResultado, type Lancamento, type Regime } from "@/lib/erp/financeiro";
import { nomeDaLinhaDre } from "@/lib/erp/dre";
import { calcularResumoFinanceiro, margemDoProjeto } from "@/lib/resumoFinanceiro";
import { custoDaTransferencia } from "@/lib/estoque/rateio";
import type { FluxoDeCaixa, PainelFinanceiro, ProjetoRentavel, ResultadoDoPeriodo } from "@/types/financeiro";
import { linhasPorConta } from "./bancosCore.server";
import { listarContas } from "./contasCore.server";
import { custosTransferidosPorProjeto } from "./depositoCore.server";
import { planoDaEmpresa } from "./planoContas.server";

// Painel, DRE, fluxo de caixa e rentabilidade. Só leitura; recebe a empresa da SESSÃO.
// Cada número vem das contas (pagar/receber e movimentos do banco) e do material que foi para projeto.

const COMPRA = { itensProduto: { select: { id: true }, take: 1 }, rateios: { select: { valorCentavos: true, obra: { select: { ehDeposito: true } } } }, obra: { select: { ehDeposito: true } } } as const;

async function contasDoResultado(empresaId: string): Promise<ContaDoResultado[]> {
  const contas = await prisma.contaFinanceira.findMany({
    where: { empresaId, status: { not: "cancelada" } },
    select: {
      id: true, tipo: true, valorCentavos: true, jurosCentavos: true, multaCentavos: true, descontoCentavos: true, dataLancamento: true, dataBaixa: true,
      status: true, categoria: true, descricao: true, parcelamentoId: true, ...COMPRA,
    },
  });
  // Os itens da compra ficam na primeira parcela: as demais são da mesma compra.
  const parcelamentosDeCompra = new Set(contas.filter((c) => c.itensProduto.length > 0 && c.parcelamentoId).map((c) => c.parcelamentoId));
  return contas.map((c) => {
    const total = Number(c.valorCentavos);
    const emProjeto = c.rateios.length
      ? c.rateios.filter((r) => !r.obra.ehDeposito).reduce((s, r) => s + Number(r.valorCentavos), 0) / (c.rateios.reduce((s, r) => s + Number(r.valorCentavos), 0) || 1)
      : c.obra && !c.obra.ehDeposito
        ? 1
        : 0;
    return {
      id: c.id,
      tipo: c.tipo,
      centavos: total,
      juros: Number(c.jurosCentavos),
      multa: Number(c.multaCentavos),
      desconto: Number(c.descontoCentavos),
      dataLancamento: c.dataLancamento,
      dataBaixa: c.dataBaixa,
      baixada: c.status === "baixada",
      categoria: c.categoria,
      descricao: c.descricao,
      mercadoria: c.itensProduto.length > 0 || (c.parcelamentoId !== null && parcelamentosDeCompra.has(c.parcelamentoId)),
      fatiaDeProjeto: emProjeto,
    };
  });
}

/** Material que saiu do depósito para projeto (e o que voltou), mais a entrada lançada à mão direto no projeto. */
async function materialNosProjetos(empresaId: string): Promise<Lancamento[]> {
  const movimentos = await prisma.movimentoEstoque.findMany({
    where: { empresaId, obra: { ehDeposito: false }, valorUnitario: { not: null }, OR: [{ origem: "transferencia" }, { origem: "manual", tipo: "entrada" }] },
    select: { tipo: true, quantidade: true, valorUnitario: true, criadoEm: true, produto: { select: { nome: true } }, obra: { select: { nome: true } } },
  });
  return movimentos.map((m) => {
    const centavos = Number(paraCentavos(custoDaTransferencia(m.quantidade, m.valorUnitario ?? 0)));
    const ida = m.tipo === "entrada";
    return { data: diaNoBrasil(m.criadoEm), linha: "csp", centavos: ida ? -centavos : centavos, descricao: `Material ${ida ? "para" : "de volta de"} ${m.obra.nome}: ${m.produto.nome}` };
  });
}

const diaNoBrasil = (iso: string) => new Date(iso).toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });

async function lancamentos(empresaId: string, regime: Regime): Promise<Lancamento[]> {
  const [contas, pagar, receber, material] = await Promise.all([contasDoResultado(empresaId), planoDaEmpresa(empresaId, "pagar"), planoDaEmpresa(empresaId, "receber"), materialNosProjetos(empresaId)]);
  const linhas = { pagar: new Map(pagar.map((c) => [c.chave, c.linhaDre])), receber: new Map(receber.map((c) => [c.chave, c.linhaDre])) };
  return [...contas.flatMap((c) => lancamentosDaConta(c, regime, (tipo, categoria) => linhas[tipo].get(categoria) || null)), ...material];
}

const noPeriodo = (l: Lancamento[], de: string, ate: string) => l.filter((x) => x.data >= de && x.data <= ate);

const somarDias = (dia: string, dias: number) => new Date(Date.parse(`${dia}T12:00:00Z`) + dias * 86_400_000).toISOString().slice(0, 10);

/** O período de mesmo tamanho imediatamente antes; meses inteiros comparam com meses inteiros. */
export function periodoAnterior(de: string, ate: string) {
  const inteiros = de.endsWith("-01") && somarDias(ate, 1).endsWith("-01");
  if (inteiros) {
    const [a1, m1] = de.split("-").map(Number) as [number, number];
    const [a2, m2] = ate.split("-").map(Number) as [number, number];
    const meses = (a2 - a1) * 12 + m2 - m1 + 1;
    return { de: new Date(Date.UTC(a1, m1 - 1 - meses, 1)).toISOString().slice(0, 10), ate: somarDias(de, -1) };
  }
  const dias = Math.round((Date.parse(ate) - Date.parse(de)) / 86_400_000) + 1;
  return { de: somarDias(de, -dias), ate: somarDias(de, -1) };
}

export async function resultadoDoPeriodo(empresaId: string, de: string, ate: string, regime: Regime): Promise<ResultadoDoPeriodo> {
  const todos = await lancamentos(empresaId, regime);
  const anterior = periodoAnterior(de, ate);
  const doPeriodo = noPeriodo(todos, de, ate).sort((a, b) => a.data.localeCompare(b.data));
  return { regime, de, ate, dre: montarDre(doPeriodo), anterior: montarDre(noPeriodo(todos, anterior.de, anterior.ate)), periodoAnterior: anterior, lancamentos: doPeriodo };
}

async function saldoEmContas(empresaId: string, hoje: string) {
  const [contas, linhas] = await Promise.all([prisma.contaBancaria.findMany({ where: { empresaId, ativa: true } }), linhasPorConta(empresaId)]);
  const centavos = contas.reduce((s, c) => s + saldoDaConta(Number(c.saldoInicialCentavos), c.dataSaldoInicial, (linhas.get(c.id) ?? []).filter((l) => l.data <= hoje)), 0);
  return { centavos, temConta: contas.length > 0 };
}

async function contasDoFluxo(empresaId: string) {
  const contas = await prisma.contaFinanceira.findMany({ where: { empresaId, status: { not: "cancelada" } }, select: { tipo: true, valorCentavos: true, status: true, dataBaixa: true, dataVencimento: true } });
  const movimento = (c: (typeof contas)[number], data: string) => ({ data, tipo: c.tipo, centavos: Number(c.valorCentavos) });
  return {
    realizados: contas.filter((c) => c.status === "baixada" && c.dataBaixa).map((c) => movimento(c, c.dataBaixa!)),
    abertos: contas.filter((c) => c.status === "em_aberto").map((c) => movimento(c, c.dataVencimento)),
  };
}

const somaDe = (l: { tipo: string; centavos: number; data: string }[], tipo: string, antesDe?: string) =>
  l.filter((x) => x.tipo === tipo && (!antesDe || x.data < antesDe)).reduce((s, x) => s + x.centavos, 0);

export async function fluxoDeCaixa(empresaId: string, de: string, ate: string, por: "dia" | "mes", hoje: string): Promise<FluxoDeCaixa> {
  const [saldo, contas] = await Promise.all([saldoEmContas(empresaId, hoje), contasDoFluxo(empresaId)]);
  return {
    periodos: montarFluxo({ de, ate, hoje, por, saldoHoje: saldo.centavos, ...contas }),
    saldoHoje: saldo.centavos,
    temConta: saldo.temConta,
    vencidos: { aReceber: somaDe(contas.abertos, "receber", hoje), aPagar: somaDe(contas.abertos, "pagar", hoje) },
  };
}

export async function painelFinanceiro(empresaId: string, hoje: string): Promise<PainelFinanceiro> {
  const [saldo, contas, todos] = await Promise.all([saldoEmContas(empresaId, hoje), contasDoFluxo(empresaId), lancamentos(empresaId, "competencia")]);
  const em30 = somarDias(hoje, 30);
  const futuros = contas.abertos.filter((c) => c.data >= hoje && c.data <= em30).sort((a, b) => a.data.localeCompare(b.data));
  let corrente = saldo.centavos;
  let menor = { centavos: corrente, data: hoje };
  for (const [i, c] of futuros.entries()) {
    corrente += c.tipo === "receber" ? c.centavos : -c.centavos;
    // Só conta o fim do dia: a ordem das contas dentro dele não importa.
    if (futuros[i + 1]?.data !== c.data && corrente < menor.centavos) menor = { centavos: corrente, data: c.data };
  }
  const [ano, mes] = hoje.split("-").map(Number) as [number, number];
  const meses = Array.from({ length: 6 }, (_, i) => new Date(Date.UTC(ano, mes - 6 + i, 1)).toISOString().slice(0, 7));
  const porMes = meses.map((m) => {
    const dre = montarDre(todos.filter((l) => l.data.startsWith(m)));
    return { mes: m, receita: dre.receitaLiquida / 100, lucro: dre.lucro / 100 };
  });
  const despesas = montarDre(todos.filter((l) => l.data.startsWith(meses.at(-1)!))).linhas.filter((l) => !l.total && l.centavos < 0 && !["emprestimos", "investimentos", "retiradas_socios", "aportes_socios"].includes(l.chave));
  return {
    saldo: saldo.centavos / 100,
    temConta: saldo.temConta,
    aReceber: somaDe(contas.abertos, "receber") / 100,
    aReceberVencido: somaDe(contas.abertos, "receber", hoje) / 100,
    aPagar: somaDe(contas.abertos, "pagar") / 100,
    aPagarVencido: somaDe(contas.abertos, "pagar", hoje) / 100,
    saldoEm30Dias: corrente / 100,
    menorSaldo: { valor: menor.centavos / 100, data: menor.data },
    meses: porMes,
    maioresDespesas: despesas.sort((a, b) => a.centavos - b.centavos).slice(0, 5).map((l) => ({ nome: l.chave === "sem_classificacao" ? l.nome : nomeDaLinhaDre(l.chave), valor: -l.centavos / 100 })),
  };
}

/** Margem de cada projeto, pela mesma conta da tela do projeto e do assistente (todo o período). */
export async function rentabilidadeDosProjetos(empresaId: string): Promise<ProjetoRentavel[]> {
  const [obras, contas, materiais] = await Promise.all([
    prisma.obra.findMany({ where: { empresaId, ehDeposito: false }, orderBy: { nome: "asc" } }),
    listarContas({ empresaId, nome: "financeiro", papel: "dono", modulos: [] }),
    custosTransferidosPorProjeto(empresaId),
  ]);
  return obras
    .map((o) => {
      const previsto = deCentavosOpcional(o.orcamentoPrevistoCentavos);
      const doProjeto = contas.filter((c) => c.obraId === o.id || c.rateios?.some((r) => r.obraId === o.id));
      const resumo = calcularResumoFinanceiro({ id: o.id, orcamentoPrevisto: previsto } as Obra, doProjeto, materiais[o.id] ?? 0);
      const m = margemDoProjeto(resumo);
      return {
        id: o.id,
        nome: o.nome,
        cliente: o.cliente,
        concluido: o.status === "concluida",
        receita: resumo.totalRecebido + resumo.totalAReceber,
        custo: m.custoRealizado + resumo.totalEmAberto,
        margem: m.margemPrevista,
        percentual: m.margemPrevistaPercentual,
        previsto,
      };
    })
    .filter((p) => p.receita !== 0 || p.custo !== 0)
    .sort((a, b) => b.margem - a.margem);
}
