import type { ModuloChave } from "@/lib/auth/modulos";

/** Catálogo único: os botões dos módulos e a tela Relatórios leem daqui. */
export interface DefinicaoRelatorio {
  chave: string;
  secao: string;
  titulo: string;
  descricao: string;
  modulo: ModuloChave;
  /** Gerado aqui: sem período, ou com período que começa no mês corrente. Sem isso nem `href`, não existe. */
  periodo?: "ate_hoje" | "mes_inteiro";
  /** Relatório que já vive na tela do módulo (usa os filtros dela): a tela central leva até lá. */
  href?: string;
}

export const RELATORIOS = [
  { chave: "contas-a-pagar", secao: "Financeiro", titulo: "Contas a pagar", descricao: "O que vence no período, com situação e favorecido.", modulo: "contas_pagar", periodo: "mes_inteiro" },
  { chave: "contas-a-receber", secao: "Financeiro", titulo: "Contas a receber", descricao: "O que há para receber no período, com situação e cliente.", modulo: "contas_receber", periodo: "mes_inteiro" },
  { chave: "dre", secao: "Financeiro", titulo: "DRE", descricao: "Resultado do período comparado ao anterior.", modulo: "financeiro", href: "/financeiro/dre" },
  { chave: "fluxo", secao: "Financeiro", titulo: "Fluxo de caixa", descricao: "Entradas, saídas e saldo por dia ou mês.", modulo: "financeiro", href: "/financeiro/fluxo" },
  { chave: "rentabilidade", secao: "Financeiro", titulo: "Rentabilidade dos projetos", descricao: "Receita, custo e margem de cada projeto.", modulo: "financeiro", href: "/financeiro/rentabilidade" },
  { chave: "bancos", secao: "Financeiro", titulo: "Extrato bancário", descricao: "Movimentações da conta escolhida.", modulo: "bancos", href: "/bancos" },
  { chave: "notas", secao: "Financeiro", titulo: "Notas de serviço", descricao: "Notas emitidas, situação e valor.", modulo: "notas_fiscais", href: "/notas-fiscais" },
  { chave: "orcamentos", secao: "Projetos", titulo: "Orçamentos", descricao: "Orçamentos por situação e cliente.", modulo: "orcamentos", href: "/orcamentos" },
  { chave: "projetos", secao: "Projetos", titulo: "Projetos", descricao: "Situação, previsto, gasto e recebido de cada projeto.", modulo: "projetos" },
  { chave: "clientes", secao: "Projetos", titulo: "Clientes", descricao: "Contatos e quanto cada um aprovou em orçamentos no período.", modulo: "clientes", periodo: "ate_hoje" },
  { chave: "compras", secao: "Compras", titulo: "Compras de mercadoria", descricao: "Compras do período e seus fornecedores.", modulo: "captura", href: "/compras" },
  { chave: "devolucoes", secao: "Compras", titulo: "Devoluções de compra", descricao: "O que voltou para o fornecedor.", modulo: "captura", href: "/compras/devolucoes" },
  { chave: "fornecedores", secao: "Compras", titulo: "Fornecedores", descricao: "Quanto foi comprado de cada um no período.", modulo: "fornecedores", periodo: "ate_hoje" },
  { chave: "produtos", secao: "Produtos e estoque", titulo: "Produtos", descricao: "Custo, preço, margem e saldo de cada produto.", modulo: "estoque" },
  { chave: "estoque", secao: "Produtos e estoque", titulo: "Posição do estoque", descricao: "Saldo e valor parado por produto.", modulo: "estoque", href: "/estoque" },
  { chave: "funcionarios", secao: "Gestão", titulo: "Funcionários", descricao: "Cargo, admissão, projeto e salário.", modulo: "funcionarios" },
] as const satisfies readonly DefinicaoRelatorio[];

export function relatorioPorChave(chave: string): DefinicaoRelatorio | undefined {
  return RELATORIOS.find((r) => r.chave === chave);
}
