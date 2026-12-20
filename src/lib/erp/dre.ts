/** Linhas do DRE (as do ERP de referência que valem para empresa de serviço). Os relatórios usam esta mesma lista. */
export const LINHAS_DRE = [
  { chave: "receita_servicos", grupo: "Receita bruta", nome: "Receita de prestação de serviços" },
  { chave: "receita_produtos", grupo: "Receita bruta", nome: "Receita de venda de materiais" },
  { chave: "outras_receitas", grupo: "Receita bruta", nome: "Outras receitas operacionais" },
  { chave: "impostos_vendas", grupo: "Deduções", nome: "Impostos sobre vendas e serviços" },
  { chave: "outras_deducoes", grupo: "Deduções", nome: "Cancelamentos, descontos e outras deduções" },
  { chave: "csp", grupo: "Custos", nome: "Custo dos serviços prestados" },
  { chave: "outros_custos", grupo: "Custos", nome: "Outros custos da operação" },
  { chave: "desp_administrativas", grupo: "Despesas operacionais", nome: "Despesas administrativas" },
  { chave: "desp_marketing", grupo: "Despesas operacionais", nome: "Despesas com marketing" },
  { chave: "desp_pessoal", grupo: "Despesas operacionais", nome: "Despesas com pessoal" },
  { chave: "desp_infraestrutura", grupo: "Despesas operacionais", nome: "Despesas com infraestrutura" },
  { chave: "desp_gerais", grupo: "Despesas operacionais", nome: "Despesas operacionais gerais" },
  { chave: "rendimentos", grupo: "Resultado financeiro", nome: "Rendimentos de aplicações" },
  { chave: "juros_recebidos", grupo: "Resultado financeiro", nome: "Juros e multas recebidos" },
  { chave: "descontos_obtidos", grupo: "Resultado financeiro", nome: "Descontos obtidos" },
  { chave: "juros_pagos", grupo: "Resultado financeiro", nome: "Juros, multas e encargos pagos" },
  { chave: "tarifas_bancarias", grupo: "Resultado financeiro", nome: "Tarifas bancárias" },
  { chave: "emprestimos", grupo: "Fora do DRE", nome: "Empréstimos e financiamentos" },
  { chave: "aportes_socios", grupo: "Fora do DRE", nome: "Aportes de sócios" },
  { chave: "retiradas_socios", grupo: "Fora do DRE", nome: "Retiradas de lucros" },
  { chave: "investimentos", grupo: "Fora do DRE", nome: "Investimentos e equipamentos" },
] as const;

export const nomeDaLinhaDre = (chave: string) => LINHAS_DRE.find((l) => l.chave === chave)?.nome ?? "Sem classificação";
