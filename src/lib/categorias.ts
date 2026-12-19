import type { CategoriaContaPagar, CategoriaContaReceber, FormaPagamento } from "@/types";

export const rotulosCategoriaPagar: Record<CategoriaContaPagar, string> = {
  aluguel: "Aluguel",
  aluguel_equipamentos: "Aluguel de equipamentos",
  fretes: "Fretes",
  pro_labore: "Retirada pró-labore",
  custo_funcionario: "Custo com funcionário",
  custo_produtos: "Custo com produtos",
  manutencao_veiculos: "Manutenção de veículos",
  custo_transporte: "Custo com transporte (Uber, gasolina, etc.)",
  outros_custos_despesas: "Outros custos e despesas gerais",
  servicos_terceiros: "Serviços de terceiros e subempreiteiros",
  ferramentas: "Ferramentas e materiais de consumo",
  energia_agua: "Energia e água",
  telefone_internet: "Telefone e internet",
  contador: "Contador e assessoria",
  sistemas: "Sistemas e assinaturas",
  marketing: "Divulgação e marketing",
  impostos: "Impostos sobre serviços (Simples, ISS)",
  tarifas_bancarias: "Tarifas bancárias",
  juros_multas: "Juros e multas pagos",
  emprestimos: "Pagamento de empréstimos",
  investimentos: "Equipamentos e investimentos",
  distribuicao_lucros: "Retirada de lucros pelos sócios",
};

export const categoriasPagar: CategoriaContaPagar[] = Object.keys(
  rotulosCategoriaPagar,
) as CategoriaContaPagar[];

export const rotulosCategoriaReceber: Record<CategoriaContaReceber, string> = {
  obras: "Projetos",
  servicos_vans: "Serviços das vans",
  manutencao: "Manutenção",
  servicos: "Serviços avulsos",
  venda_materiais: "Venda de materiais",
  outras_receitas: "Outras receitas",
  rendimentos: "Rendimentos de aplicações",
  emprestimo_recebido: "Empréstimos recebidos",
  aporte_socios: "Aportes dos sócios",
};

export const categoriasReceber: CategoriaContaReceber[] = Object.keys(
  rotulosCategoriaReceber,
) as CategoriaContaReceber[];

export const rotulosFormaPagamento: Record<FormaPagamento, string> = {
  dinheiro: "Dinheiro",
  pix: "PIX",
  cartao_credito: "Cartão de crédito",
  cartao_debito: "Cartão de débito",
  transferencia: "Transferência (TED/DOC)",
  boleto: "Boleto",
  cheque: "Cheque",
};

export const formasPagamento: FormaPagamento[] = Object.keys(rotulosFormaPagamento) as FormaPagamento[];

/** Formas de pagamento padrão que fazem sentido parcelar em várias datas de vencimento. */
export const FORMAS_PAGAMENTO_PARCELAVEIS = ["boleto", "cartao_credito"];
