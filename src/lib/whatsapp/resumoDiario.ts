// Texto do resumo diário do WhatsApp. Montado pelo sistema (sem IA, custo zero) com dados já filtrados pelas
// permissões da pessoa: um bloco ausente (null) é algo que ela não pode ver, e some do texto.

/** Hora local a partir da qual o resumo do dia sai. */
export const HORA_RESUMO_DIARIO = 8;

export interface ItemResumo {
  nome: string;
  valor: number;
}

export interface TotalResumo {
  total: number;
  quantidade: number;
  itens: ItemResumo[];
}

export interface DadosResumoDiario {
  nome: string;
  /** aaaa-mm-dd */
  hoje: string;
  pagarHoje: TotalResumo | null;
  receberHoje: TotalResumo | null;
  pagarAtrasado: { total: number; quantidade: number } | null;
  receberAtrasado: { total: number; quantidade: number } | null;
  /** Compromissos de hoje; null sem acesso ao calendário. */
  agenda: { hora: string | null; titulo: string }[] | null;
}

const real = (v: number) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const contas = (n: number) => `${n} ${n === 1 ? "conta" : "contas"}`;
const MAX_ITENS = 3;

function bloco(titulo: string, t: TotalResumo): string[] {
  const linhas = [`*${titulo}:* ${real(t.total)} (${contas(t.quantidade)})`, ...t.itens.slice(0, MAX_ITENS).map((i) => `• ${i.nome} · ${real(i.valor)}`)];
  if (t.quantidade > MAX_ITENS) linhas.push(`• e mais ${t.quantidade - MAX_ITENS}`);
  return linhas;
}

/** O resumo do dia, ou null quando não há nada para contar (dia vazio não gera mensagem). */
export function textoResumoDiario(d: DadosResumoDiario): string | null {
  const partes: string[][] = [];
  if (d.pagarHoje && d.pagarHoje.quantidade > 0) partes.push(bloco("A pagar hoje", d.pagarHoje));
  if (d.receberHoje && d.receberHoje.quantidade > 0) partes.push(bloco("A receber hoje", d.receberHoje));
  const atrasos = [
    ...(d.pagarAtrasado && d.pagarAtrasado.quantidade > 0 ? [`${real(d.pagarAtrasado.total)} a pagar (${contas(d.pagarAtrasado.quantidade)})`] : []),
    ...(d.receberAtrasado && d.receberAtrasado.quantidade > 0 ? [`${real(d.receberAtrasado.total)} a receber (${contas(d.receberAtrasado.quantidade)})`] : []),
  ];
  if (atrasos.length > 0) partes.push([`*Atrasadas:* ${atrasos.join(" · ")}`]);
  if (d.agenda && d.agenda.length > 0) {
    const itens = d.agenda.slice(0, 5).map((c) => `• ${c.hora ?? "Dia todo"} · ${c.titulo}`);
    if (d.agenda.length > 5) itens.push(`• e mais ${d.agenda.length - 5}`);
    partes.push(["*Agenda de hoje:*", ...itens]);
  }
  if (partes.length === 0) return null;
  const primeiroNome = d.nome.trim().split(/\s+/)[0] || "tudo bem";
  return [
    `Bom dia, ${primeiroNome}! Seu resumo de ${d.hoje.slice(8, 10)}/${d.hoje.slice(5, 7)}:`,
    ...partes.map((p) => p.join("\n")),
    "Para ver os detalhes ou dar baixa, é só me responder por aqui.",
    `_Para não receber mais, responda "parar resumo diário"._`,
  ].join("\n\n");
}
