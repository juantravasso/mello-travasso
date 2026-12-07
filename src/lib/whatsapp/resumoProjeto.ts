// Texto do resumo de um projeto encerrado pelo WhatsApp. Puro e testável: recebe os números já calculados pelo mesmo
// cálculo da tela do projeto (calcularResumoFinanceiro + margemDoProjeto).

export interface ResumoFinalProjeto {
  nome: string;
  cliente: string;
  dataInicio: string;
  dataFim: string;
  orcamento: number | null;
  recebido: number;
  aReceber: number;
  pago: number;
  aPagar: number;
  materiais: number;
  custoRealizado: number;
  lucroRealizado: number;
  lucroPrevisto: number;
  margemPrevistaPercentual: number | null;
  categorias: { nome: string; valor: number }[];
  produtos: { nome: string; quantidade: number; unidade: string; custo: number }[];
  /** A pessoa não vê um dos lados das contas: o resultado fica incompleto. */
  incompleto: boolean;
}

const MAX_LINHAS = 6;
const real = (v: number) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const dataBr = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}`;
const dias = (de: string, ate: string) => Math.max(0, Math.round((Date.parse(`${ate}T12:00:00Z`) - Date.parse(`${de}T12:00:00Z`)) / 86_400_000));

function listar<T>(itens: readonly T[], linha: (item: T) => string): string[] {
  const mostradas = itens.slice(0, MAX_LINHAS).map(linha);
  if (itens.length > MAX_LINHAS) mostradas.push(`• e mais ${itens.length - MAX_LINHAS}`);
  return mostradas;
}

export function textoResumoFinal(r: ResumoFinalProjeto): string {
  const resultado = r.lucroRealizado >= 0 ? "Lucro" : "Prejuízo";
  const previsto = r.lucroPrevisto >= 0 ? "lucro" : "prejuízo";
  const linhas = [
    `*Projeto ${r.nome} encerrado*`,
    `Cliente: ${r.cliente}`,
    `Período: ${dataBr(r.dataInicio)} a ${dataBr(r.dataFim)} (${dias(r.dataInicio, r.dataFim)} dias)`,
    "",
    "*Dinheiro que entrou*",
    `• Recebido: ${real(r.recebido)}`,
    ...(r.aReceber > 0 ? [`• Ainda a receber: ${real(r.aReceber)}`] : []),
    "",
    "*Gastos*",
    `• Contas pagas: ${real(r.pago)}`,
    ...(r.materiais !== 0 ? [`• Material do estoque: ${real(r.materiais)}`] : []),
    `• Total gasto: ${real(r.custoRealizado)}`,
    ...(r.aPagar > 0 ? [`• Ainda a pagar: ${real(r.aPagar)}`] : []),
    ...(r.orcamento !== null && r.orcamento > 0
      ? [`• Orçamento: ${real(r.orcamento)} (usou ${Math.round((r.custoRealizado / r.orcamento) * 100)}%)`]
      : []),
    "",
    `*${resultado} até agora: ${real(Math.abs(r.lucroRealizado))}*`,
    ...(r.aReceber > 0 || r.aPagar > 0
      ? [
          `Quando pagar e receber o que falta: ${previsto} de ${real(Math.abs(r.lucroPrevisto))}${
            r.margemPrevistaPercentual !== null ? ` (margem de ${r.margemPrevistaPercentual.toFixed(1).replace(".", ",")}%)` : ""
          }.`,
        ]
      : r.margemPrevistaPercentual !== null
        ? [`Margem: ${r.margemPrevistaPercentual.toFixed(1).replace(".", ",")}%.`]
        : []),
    ...(r.categorias.length > 0 ? ["", "*Gastos por categoria*", ...listar(r.categorias, (c) => `• ${c.nome}: ${real(c.valor)}`)] : []),
    ...(r.produtos.length > 0
      ? ["", "*Materiais usados*", ...listar(r.produtos, (p) => `• ${p.nome}: ${p.quantidade.toLocaleString("pt-BR")} ${p.unidade} (${real(p.custo)})`)]
      : []),
    "",
    r.incompleto
      ? "Atenção: o seu acesso não mostra todas as contas, então estes números estão incompletos."
      : "É a conta do que foi lançado no Elo: impostos e gastos não lançados não entram.",
  ];
  return linhas.join("\n");
}
