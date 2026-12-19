/**
 * Plano de contas: a lista padrão fica no código (as chaves são os valores gravados nos lançamentos) e a empresa só
 * guarda no banco o que mudou ou criou.
 */
import { rotulosCategoriaPagar, rotulosCategoriaReceber } from "@/lib/categorias";
import type { ContaPlano, TipoConta } from "@/types";

// chave: [código, grupo, linha do DRE]
const PAGAR: Record<string, [string, string, string]> = {
  custo_produtos: ["2.01", "Custos dos serviços", "csp"],
  servicos_terceiros: ["2.02", "Custos dos serviços", "csp"],
  aluguel_equipamentos: ["2.03", "Custos dos serviços", "csp"],
  fretes: ["2.04", "Custos dos serviços", "csp"],
  ferramentas: ["2.05", "Custos dos serviços", "csp"],
  custo_funcionario: ["2.11", "Pessoal", "desp_pessoal"],
  pro_labore: ["2.12", "Pessoal", "desp_pessoal"],
  aluguel: ["2.21", "Estrutura", "desp_infraestrutura"],
  energia_agua: ["2.22", "Estrutura", "desp_infraestrutura"],
  telefone_internet: ["2.23", "Estrutura", "desp_infraestrutura"],
  manutencao_veiculos: ["2.31", "Veículos e transporte", "desp_gerais"],
  custo_transporte: ["2.32", "Veículos e transporte", "desp_gerais"],
  contador: ["2.41", "Administrativas", "desp_administrativas"],
  sistemas: ["2.42", "Administrativas", "desp_administrativas"],
  marketing: ["2.43", "Administrativas", "desp_marketing"],
  outros_custos_despesas: ["2.49", "Administrativas", "desp_gerais"],
  impostos: ["2.51", "Impostos", "impostos_vendas"],
  tarifas_bancarias: ["2.61", "Financeiro", "tarifas_bancarias"],
  juros_multas: ["2.62", "Financeiro", "juros_pagos"],
  emprestimos: ["2.71", "Fora do resultado", "emprestimos"],
  investimentos: ["2.72", "Fora do resultado", "investimentos"],
  distribuicao_lucros: ["2.73", "Fora do resultado", "retiradas_socios"],
};
const RECEBER: Record<string, [string, string, string]> = {
  obras: ["1.01", "Serviços", "receita_servicos"],
  servicos: ["1.02", "Serviços", "receita_servicos"],
  manutencao: ["1.03", "Serviços", "receita_servicos"],
  servicos_vans: ["1.04", "Serviços", "receita_servicos"],
  venda_materiais: ["1.11", "Outras receitas", "receita_produtos"],
  rendimentos: ["1.12", "Outras receitas", "rendimentos"],
  outras_receitas: ["1.19", "Outras receitas", "outras_receitas"],
  emprestimo_recebido: ["1.71", "Fora do resultado", "emprestimos"],
  aporte_socios: ["1.72", "Fora do resultado", "aportes_socios"],
};

export interface AjusteDoPlano {
  chave: string;
  codigo: string | null;
  nome: string | null;
  grupo: string | null;
  linhaDre: string | null;
  ativo: boolean;
}

const porCodigo = (a: ContaPlano, b: ContaPlano) => a.codigo.localeCompare(b.codigo, "pt-BR", { numeric: true }) || a.nome.localeCompare(b.nome, "pt-BR");

/** Próximo código livre da faixa (1.x receber, 2.x pagar). */
export function proximoCodigo(tipo: TipoConta, codigos: string[]): string {
  const faixa = tipo === "pagar" ? "2" : "1";
  const usados = codigos.flatMap((c) => (c.startsWith(`${faixa}.`) ? [Number(c.slice(2))] : [])).filter(Number.isFinite);
  return `${faixa}.${String(Math.max(0, ...usados) + 1).padStart(2, "0")}`;
}

export function montarPlano(tipo: TipoConta, criadas: { id: string; rotulo: string }[], ajustes: AjusteDoPlano[]): ContaPlano[] {
  const padroes = tipo === "pagar" ? PAGAR : RECEBER;
  const rotulos: Record<string, string> = tipo === "pagar" ? rotulosCategoriaPagar : rotulosCategoriaReceber;
  const porChave = new Map(ajustes.map((a) => [a.chave, a]));
  const montar = (chave: string, nome: string, codigo: string, grupo: string, linhaDre: string, padrao: boolean): ContaPlano => {
    const a = porChave.get(chave);
    return {
      chave,
      tipo,
      // Nas contas criadas pela empresa o nome mora no cadastro dela; nas padrão, no ajuste.
      nome: (padrao && a?.nome) || nome,
      codigo: a?.codigo ?? codigo,
      grupo: a?.grupo ?? grupo,
      linhaDre: a?.linhaDre ?? linhaDre,
      ativo: a?.ativo ?? true,
      padrao,
    };
  };
  const contas = Object.entries(padroes).map(([chave, [codigo, grupo, linha]]) => montar(chave, rotulos[chave] ?? chave, codigo, grupo, linha, true));
  for (const c of criadas) contas.push(montar(c.id, c.rotulo, porChave.get(c.id)?.codigo ?? proximoCodigo(tipo, contas.map((x) => x.codigo)), "", "", false));
  return contas.sort(porCodigo);
}
