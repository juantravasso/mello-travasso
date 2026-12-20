// Regras puras do financeiro: DRE (competência ou caixa) e projeção do fluxo de caixa. Tudo em centavos inteiros.
import { LINHAS_DRE, nomeDaLinhaDre } from "./dre";

export type Regime = "competencia" | "caixa";

/** Uma conta a pagar ou a receber (inclui entradas e saídas do banco), já não cancelada. */
export interface ContaDoResultado {
  id: string;
  tipo: "pagar" | "receber";
  /** Total; na conta baixada é o que de fato foi pago (com juros, multa e desconto). */
  centavos: number;
  juros: number;
  multa: number;
  desconto: number;
  dataLancamento: string;
  dataBaixa: string | null;
  baixada: boolean;
  categoria: string | null;
  descricao: string;
  /** Compra de mercadoria: o custo depende de onde o material foi parar. */
  mercadoria: boolean;
  /** 0 a 1: parte do valor que é de projeto (o resto é de depósito, ou sem projeto). */
  fatiaDeProjeto: number;
}

export interface Lancamento {
  data: string;
  /** Chave de LINHAS_DRE; null = categoria sem classificação. */
  linha: string | null;
  /** Com sinal: positivo aumenta o lucro. */
  centavos: number;
  descricao: string;
}

/** Categorias gravadas por outros módulos, que não são chaves do plano de contas. */
const FIXAS: Record<string, string> = {
  // Orçamentos aprovados antes da correção gravaram o rótulo em vez da chave.
  Serviços: "receita_servicos",
  // Dinheiro devolvido pelo fornecedor desfaz uma compra: não é receita.
  "Devolução de compra": "estoque",
};

export function lancamentosDaConta(c: ContaDoResultado, regime: Regime, linhaDaCategoria: (tipo: "pagar" | "receber", categoria: string) => string | null): Lancamento[] {
  if (regime === "caixa" && !(c.baixada && c.dataBaixa)) return [];
  const data = regime === "caixa" ? c.dataBaixa! : c.dataLancamento;
  const sinal = c.tipo === "receber" ? 1 : -1;
  const principal = c.centavos - c.juros - c.multa + c.desconto;
  const linha = c.categoria ? (FIXAS[c.categoria] ?? linhaDaCategoria(c.tipo, c.categoria)) : null;
  const saida: Lancamento[] = [];
  const lancar = (chave: string | null, centavos: number, descricao = c.descricao) => {
    if (centavos !== 0) saida.push({ data, linha: chave, centavos, descricao });
  };

  if (linha === "estoque") return [];
  if (c.mercadoria && c.tipo === "pagar") {
    // Só o que foi para projeto é custo; o que ficou no depósito é estoque.
    lancar("csp", -Math.round(principal * c.fatiaDeProjeto));
  } else {
    lancar(linha, sinal * principal);
  }
  const encargos = c.juros + c.multa;
  if (c.tipo === "pagar") {
    lancar("juros_pagos", -encargos, `Juros e multa · ${c.descricao}`);
    lancar("descontos_obtidos", c.desconto, `Desconto obtido · ${c.descricao}`);
  } else {
    lancar("juros_recebidos", encargos, `Juros e multa · ${c.descricao}`);
    lancar("outras_deducoes", -c.desconto, `Desconto concedido · ${c.descricao}`);
  }
  return saida;
}

const GRUPOS = ["Receita bruta", "Deduções", "Custos", "Despesas operacionais", "Resultado financeiro", "Fora do DRE"] as const;

export interface LinhaDoDre {
  chave: string;
  nome: string;
  centavos: number;
  /** Subtotal calculado (receita líquida, lucro…), não uma linha de lançamentos. */
  total?: boolean;
}

export interface Dre {
  linhas: LinhaDoDre[];
  receitaLiquida: number;
  lucro: number;
  /** Lucro ÷ receita líquida, em %. */
  margem: number | null;
  semClassificacao: number;
}

export function montarDre(lancamentos: readonly Lancamento[]): Dre {
  const porLinha = new Map<string | null, number>();
  for (const l of lancamentos) {
    const chave = LINHAS_DRE.some((x) => x.chave === l.linha) ? l.linha : null;
    porLinha.set(chave, (porLinha.get(chave) ?? 0) + l.centavos);
  }
  const doGrupo = (grupo: (typeof GRUPOS)[number]) =>
    LINHAS_DRE.filter((l) => l.grupo === grupo && porLinha.get(l.chave)).map((l) => ({ chave: l.chave, nome: nomeDaLinhaDre(l.chave), centavos: porLinha.get(l.chave)! }));
  const soma = (linhas: LinhaDoDre[]) => linhas.reduce((s, l) => s + l.centavos, 0);
  const subtotal = (chave: string, nome: string, centavos: number): LinhaDoDre => ({ chave, nome, centavos, total: true });

  const [bruta, deducoes, custos, despesas, financeiro, fora] = GRUPOS.map(doGrupo) as [LinhaDoDre[], LinhaDoDre[], LinhaDoDre[], LinhaDoDre[], LinhaDoDre[], LinhaDoDre[]];
  const semClassificacao = porLinha.get(null) ?? 0;
  const receitaLiquida = soma(bruta) + soma(deducoes);
  const lucroBruto = receitaLiquida + soma(custos);
  const operacional = lucroBruto + soma(despesas);
  const lucro = operacional + soma(financeiro) + semClassificacao;
  const linhas = [
    ...bruta,
    ...deducoes,
    subtotal("receita_liquida", "Receita líquida", receitaLiquida),
    ...custos,
    subtotal("lucro_bruto", "Lucro bruto", lucroBruto),
    ...despesas,
    subtotal("resultado_operacional", "Resultado operacional", operacional),
    ...financeiro,
    ...(semClassificacao ? [{ chave: "sem_classificacao", nome: "Sem classificação", centavos: semClassificacao }] : []),
    subtotal("lucro", "Lucro líquido", lucro),
    ...fora,
  ];
  return { linhas, receitaLiquida, lucro, margem: receitaLiquida > 0 ? Math.round((lucro / receitaLiquida) * 1000) / 10 : null, semClassificacao };
}

export interface Movimento {
  data: string;
  tipo: "pagar" | "receber";
  centavos: number;
}

export interface PeriodoDoFluxo {
  chave: string;
  entrou: number;
  saiu: number;
  aReceber: number;
  aPagar: number;
  /** Saldo projetado no fim do período; null no passado (o saldo de então está no extrato). */
  saldo: number | null;
}

/**
 * Fluxo por dia ou por mês. `realizados` têm a data da baixa e `abertos` o vencimento. A projeção parte do saldo de hoje
 * e soma o que vence de hoje em diante; o que já venceu fica fora dela (é cobrança, não previsão).
 */
export function montarFluxo(p: { de: string; ate: string; hoje: string; por: "dia" | "mes"; saldoHoje: number; realizados: readonly Movimento[]; abertos: readonly Movimento[] }): PeriodoDoFluxo[] {
  const chaveDe = (data: string) => (p.por === "mes" ? data.slice(0, 7) : data);
  const periodos = new Map<string, PeriodoDoFluxo>();
  const periodo = (chave: string) => {
    let x = periodos.get(chave);
    if (!x) periodos.set(chave, (x = { chave, entrou: 0, saiu: 0, aReceber: 0, aPagar: 0, saldo: null }));
    return x;
  };
  for (const m of p.realizados) {
    if (m.data < p.de || m.data > p.ate) continue;
    const x = periodo(chaveDe(m.data));
    if (m.tipo === "receber") x.entrou += m.centavos;
    else x.saiu += m.centavos;
  }
  for (const m of p.abertos) {
    if (m.data < p.de || m.data > p.ate || m.data < p.hoje) continue;
    const x = periodo(chaveDe(m.data));
    if (m.tipo === "receber") x.aReceber += m.centavos;
    else x.aPagar += m.centavos;
  }
  const lista = [...periodos.values()].sort((a, b) => a.chave.localeCompare(b.chave));
  for (const x of lista) {
    if (x.chave < chaveDe(p.hoje)) continue;
    x.saldo = p.abertos
      .filter((m) => m.data >= p.hoje && chaveDe(m.data) <= x.chave)
      .reduce((s, m) => s + (m.tipo === "receber" ? m.centavos : -m.centavos), p.saldoHoje);
  }
  return lista;
}
