// Regras puras do orçamento de serviço: totais, validade, parcelas sugeridas e a mensagem enviada ao cliente.
import type { LinhaOrcamento, StatusOrcamento } from "@/types/orcamento";

const centavos = (v: number) => Math.round(v * 100 + 1e-6);

export const totalDaLinha = (l: Pick<LinhaOrcamento, "quantidade" | "valorUnitario">) => centavos(l.quantidade * l.valorUnitario) / 100;

export function totaisDoOrcamento(itens: readonly Pick<LinhaOrcamento, "tipo" | "quantidade" | "valorUnitario">[], desconto: number) {
  const soma = (tipo: LinhaOrcamento["tipo"]) => itens.filter((i) => i.tipo === tipo).reduce((s, i) => s + centavos(totalDaLinha(i)), 0);
  const servicos = soma("servico");
  const materiais = soma("material");
  return { servicos: servicos / 100, materiais: materiais / 100, subtotal: (servicos + materiais) / 100, total: (servicos + materiais - centavos(desconto)) / 100 };
}

/** Passou da validade sem resposta. */
export const estaVencido = (o: { status: StatusOrcamento; validadeAte: string }, hoje: string) => (o.status === "rascunho" || o.status === "enviado") && o.validadeAte < hoje;

/** Mesmo dia nos meses seguintes; dia que o mês não tem vira o último dia dele. */
export function somarMeses(data: string, meses: number): string {
  const [ano, mes, dia] = data.split("-").map(Number) as [number, number, number];
  const ultimo = new Date(Date.UTC(ano, mes - 1 + meses + 1, 0)).getUTCDate();
  return new Date(Date.UTC(ano, mes - 1 + meses, Math.min(dia, ultimo))).toISOString().slice(0, 10);
}

/** Divide o total em parcelas mensais iguais; os centavos que sobram vão para as primeiras. */
export function parcelasSugeridas(total: number, quantas: number, primeira: string) {
  const inteiro = centavos(total);
  const base = Math.floor(inteiro / quantas);
  const resto = inteiro - base * quantas;
  return Array.from({ length: quantas }, (_, i) => ({ valor: (base + (i < resto ? 1 : 0)) / 100, dataVencimento: somarMeses(primeira, i) }));
}

export function mensagemDoOrcamento(o: { numero: number; titulo: string; total: number; validadeAte: string; clienteNome: string; empresa: string }): string {
  const valor = o.total.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
  return `Olá, ${o.clienteNome}! Segue o orçamento nº ${o.numero} da ${o.empresa}: ${o.titulo}. Valor total ${valor}, válido até ${o.validadeAte.split("-").reverse().join("/")}. Posso enviar o PDF e tirar qualquer dúvida.`;
}
