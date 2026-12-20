import "server-only";

import { formatarData, formatarMoeda } from "@/lib/formatadores";
import { prisma } from "@/lib/prisma";
import type { DesempenhoUsuario, RelatorioGerado } from "@/types/relatorio";
import { listarContas } from "./contasCore.server";
import { custosTransferidosPorProjeto } from "./depositoCore.server";
import { ErroDeNegocio } from "./resultado.server";

/** Relatórios em tabela. Só leitura; a empresa vem da SESSÃO e quem pode ver é decidido pela ação. */

const DATA = /^\d{4}-\d{2}-\d{2}$/;
const reais = (centavos: bigint | number) => Number(centavos) / 100;
const dinheiro = (valor: number) => formatarMoeda(valor);
const data = (iso?: string | null) => (iso ? formatarData(iso) : "—");
const col = (titulo: string, direita?: boolean) => ({ titulo, direita });
const somar = <T,>(lista: T[], valor: (t: T) => number) => lista.reduce((s, t) => s + valor(t), 0);
const cidadeDe = (e: { cidade: string | null; estado: string | null }) => [e.cidade, e.estado].filter(Boolean).join("/") || "—";

function periodoValido(de: string, ate: string) {
  if (!DATA.test(de) || !DATA.test(ate) || de > ate) throw new ErroDeNegocio("Informe um período válido.");
}

async function contas(empresaId: string, tipo: "pagar" | "receber", de: string, ate: string, hoje: string): Promise<RelatorioGerado> {
  const todas = await listarContas({ empresaId, nome: "relatorios", papel: "dono", modulos: [] }, { tipo });
  const lista = todas.filter((c) => c.status !== "cancelada" && c.dataVencimento >= de && c.dataVencimento <= ate).sort((a, b) => a.dataVencimento.localeCompare(b.dataVencimento));
  const situacao = (c: (typeof lista)[number]) => (c.dataBaixa ? (tipo === "pagar" ? "Paga" : "Recebida") : c.dataVencimento < hoje ? "Vencida" : "Em aberto");
  const aberto = somar(lista.filter((c) => !c.dataBaixa), (c) => c.valor);
  const vencido = somar(lista.filter((c) => !c.dataBaixa && c.dataVencimento < hoje), (c) => c.valor);
  return {
    colunas: [col("Vencimento"), col(tipo === "pagar" ? "Favorecido" : "Cliente"), col("Descrição"), col("Situação"), col("Baixa"), col("Valor", true)],
    linhas: lista.map((c) => ({ id: c.id, celulas: [data(c.dataVencimento), c.favorecidoOuCliente, c.descricao, situacao(c), data(c.dataBaixa), dinheiro(c.valor)] })),
    resumo: `${lista.length} contas · total ${dinheiro(somar(lista, (c) => c.valor))} · em aberto ${dinheiro(aberto)} · vencido ${dinheiro(vencido)}`,
  };
}

async function clientes(empresaId: string, de: string, ate: string): Promise<RelatorioGerado> {
  const [lista, aprovados] = await Promise.all([
    prisma.cliente.findMany({ where: { empresaId }, orderBy: { razaoSocial: "asc" } }),
    prisma.orcamento.findMany({ where: { empresaId, status: "aprovado" }, select: { clienteId: true, totalCentavos: true, respondidoEm: true } }),
  ]);
  const noPeriodo = aprovados.filter((o) => dentro(o.respondidoEm, de, ate));
  const linhas = lista
    .map((c) => {
      const dele = noPeriodo.filter((o) => o.clienteId === c.id);
      return { c, quantos: dele.length, total: somar(dele, (o) => reais(o.totalCentavos)) };
    })
    .sort((a, b) => b.total - a.total);
  return {
    colunas: [col("Cliente"), col("CPF/CNPJ"), col("Telefone"), col("E-mail"), col("Cidade"), col("Aprovados", true), col("Valor aprovado", true)],
    linhas: linhas.map(({ c, quantos, total }) => ({ id: c.id, celulas: [c.nomeFantasia || c.razaoSocial, c.documento || "—", c.telefone || "—", c.email || "—", cidadeDe(c), String(quantos), dinheiro(total)] })),
    resumo: `${lista.length} clientes · aprovado no período ${dinheiro(somar(linhas, (l) => l.total))}`,
  };
}

async function fornecedores(empresaId: string, de: string, ate: string): Promise<RelatorioGerado> {
  const [lista, compras] = await Promise.all([
    prisma.fornecedor.findMany({ where: { empresaId }, orderBy: { nome: "asc" } }),
    prisma.compra.findMany({ where: { empresaId, status: "efetivada", dataCompra: { gte: de, lte: ate } }, select: { fornecedorId: true, valorTotalCentavos: true, dataCompra: true } }),
  ]);
  const linhas = lista
    .map((f) => {
      const dele = compras.filter((c) => c.fornecedorId === f.id);
      return { f, quantas: dele.length, total: somar(dele, (c) => reais(c.valorTotalCentavos)), ultima: dele.map((c) => c.dataCompra).sort().at(-1) };
    })
    .sort((a, b) => b.total - a.total);
  const geral = somar(linhas, (l) => l.total);
  return {
    colunas: [col("Fornecedor"), col("CNPJ/CPF"), col("Telefone"), col("Cidade"), col("Compras", true), col("Última compra"), col("Total", true), col("% das compras", true)],
    linhas: linhas.map(({ f, quantas, total, ultima }) => ({
      id: f.id,
      celulas: [f.nomeFantasia || f.nome, f.documento || "—", f.telefone || "—", cidadeDe(f), String(quantas), data(ultima), dinheiro(total), geral ? `${((total / geral) * 100).toFixed(1).replace(".", ",")}%` : "—"],
    })),
    resumo: `${lista.length} fornecedores · comprado no período ${dinheiro(geral)}`,
  };
}

async function funcionarios(empresaId: string): Promise<RelatorioGerado> {
  const [lista, obras] = await Promise.all([prisma.funcionario.findMany({ where: { empresaId }, orderBy: { nome: "asc" } }), prisma.obra.findMany({ where: { empresaId }, select: { id: true, nome: true } })]);
  const projeto = new Map(obras.map((o) => [o.id, o.nome]));
  const ativos = lista.filter((f) => f.status === "ativo");
  return {
    colunas: [col("Nome"), col("Cargo"), col("Telefone"), col("Admissão"), col("Projeto"), col("Situação"), col("Salário", true)],
    linhas: lista.map((f) => ({
      id: f.id,
      celulas: [f.nome, f.cargo || "—", f.telefone || "—", data(f.dataAdmissao), (f.obraId && projeto.get(f.obraId)) || "—", f.status === "ativo" ? "Ativo" : "Inativo", f.salarioCentavos == null ? "—" : dinheiro(reais(f.salarioCentavos))],
    })),
    resumo: `${ativos.length} ativos de ${lista.length} · salários dos ativos ${dinheiro(somar(ativos, (f) => reais(f.salarioCentavos ?? 0)))}`,
  };
}

async function projetos(empresaId: string): Promise<RelatorioGerado> {
  const [obras, lista, materiais] = await Promise.all([
    prisma.obra.findMany({ where: { empresaId, ehDeposito: false }, orderBy: { nome: "asc" } }),
    listarContas({ empresaId, nome: "relatorios", papel: "dono", modulos: [] }),
    custosTransferidosPorProjeto(empresaId),
  ]);
  const linhas = obras.map((o) => {
    let gasto = materiais[o.id] ?? 0;
    let recebido = 0;
    for (const c of lista) {
      if (c.status === "cancelada") continue;
      // Conta rateada: só a parte deste projeto.
      const parte = c.rateios?.length ? somar(c.rateios.filter((r) => r.obraId === o.id), (r) => r.valor) : c.obraId === o.id ? c.valor : 0;
      if (c.tipo === "pagar") gasto += parte;
      else if (c.dataBaixa) recebido += parte;
    }
    return { o, gasto, recebido, previsto: o.orcamentoPrevistoCentavos == null ? null : reais(o.orcamentoPrevistoCentavos) };
  });
  const STATUS: Record<string, string> = { planejamento: "Planejamento", em_andamento: "Em andamento", pausada: "Pausado", concluida: "Concluído" };
  return {
    colunas: [col("Projeto"), col("Cliente"), col("Situação"), col("Início"), col("Previsto", true), col("Gasto", true), col("Recebido", true), col("Recebido − gasto", true)],
    linhas: linhas.map(({ o, gasto, recebido, previsto }) => ({
      id: o.id,
      celulas: [o.nome, o.cliente, STATUS[o.status] ?? o.status, data(o.dataInicio), previsto == null ? "—" : dinheiro(previsto), dinheiro(gasto), dinheiro(recebido), dinheiro(recebido - gasto)],
    })),
    resumo: `${linhas.length} projetos · gasto ${dinheiro(somar(linhas, (l) => l.gasto))} · recebido ${dinheiro(somar(linhas, (l) => l.recebido))}`,
  };
}

async function produtos(empresaId: string): Promise<RelatorioGerado> {
  const lista = await prisma.produto.findMany({ where: { empresaId, ativo: true }, include: { saldos: true }, orderBy: { nome: "asc" } });
  const linhas = lista.map((p) => {
    const saldo = somar(p.saldos, (s) => s.quantidade);
    return { p, saldo, custo: p.custoMedio ?? 0, preco: p.precoVendaCentavos == null ? null : reais(p.precoVendaCentavos), baixo: p.estoqueMinimo != null && saldo < p.estoqueMinimo };
  });
  const numero = (n: number) => n.toLocaleString("pt-BR", { maximumFractionDigits: 3 });
  return {
    colunas: [col("Produto"), col("SKU"), col("Unidade"), col("Custo médio", true), col("Preço de venda", true), col("Margem", true), col("Saldo", true), col("Mínimo", true)],
    linhas: linhas.map(({ p, saldo, custo, preco, baixo }) => ({
      id: p.id,
      celulas: [p.nome, p.sku || "—", p.unidade || "—", dinheiro(custo), preco == null ? "—" : dinheiro(preco), preco ? `${(((preco - custo) / preco) * 100).toFixed(1).replace(".", ",")}%` : "—", `${numero(saldo)}${baixo ? " (abaixo do mínimo)" : ""}`, p.estoqueMinimo == null ? "—" : numero(p.estoqueMinimo)],
    })),
    resumo: `${linhas.length} produtos ativos · ${linhas.filter((l) => l.baixo).length} abaixo do mínimo · estoque a custo ${dinheiro(somar(linhas, (l) => l.saldo * l.custo))}`,
  };
}

export async function gerarRelatorio(empresaId: string, chave: string, de: string, ate: string, hoje: string): Promise<RelatorioGerado> {
  if (chave === "projetos") return projetos(empresaId);
  if (chave === "produtos") return produtos(empresaId);
  if (chave === "funcionarios") return funcionarios(empresaId);
  periodoValido(de, ate);
  if (chave === "contas-a-pagar") return contas(empresaId, "pagar", de, ate, hoje);
  if (chave === "contas-a-receber") return contas(empresaId, "receber", de, ate, hoje);
  if (chave === "clientes") return clientes(empresaId, de, ate);
  if (chave === "fornecedores") return fornecedores(empresaId, de, ate);
  throw new ErroDeNegocio("Relatório não encontrado.");
}

/** O instante guardado em UTC vira o dia no Brasil antes de comparar com o período. */
function dentro(instante: string | null, de: string, ate: string) {
  if (!instante) return false;
  const dia = new Date(instante).toLocaleDateString("sv-SE", { timeZone: "America/Sao_Paulo" });
  return dia >= de && dia <= ate;
}

/** Aprovados, recusados e cancelados contam na data da resposta; os em aberto, na data do orçamento. */
export async function desempenhoDoUsuario(empresaId: string, usuarioId: string, de: string, ate: string): Promise<DesempenhoUsuario> {
  periodoValido(de, ate);
  const usuario = await prisma.usuario.findFirst({ where: { id: usuarioId, empresaId }, select: { nome: true } });
  if (!usuario) throw new ErroDeNegocio("Usuário não encontrado.");
  const todos = await prisma.orcamento.findMany({
    // Orçamentos antigos não guardavam quem criou além do nome.
    where: { empresaId, OR: [{ criadoPorId: usuarioId }, { criadoPorId: null, criadoPorNome: usuario.nome }] },
    include: { cliente: { select: { razaoSocial: true, nomeFantasia: true } } },
    orderBy: { numero: "desc" },
  });
  const aberto = (s: string) => s === "rascunho" || s === "enviado";
  const lista = todos.filter((o) => (aberto(o.status) ? o.data >= de && o.data <= ate : dentro(o.respondidoEm ?? o.atualizadoEm, de, ate)));
  const de_ = (s: string) => lista.filter((o) => o.status === s);
  const emAberto = lista.filter((o) => aberto(o.status));
  return {
    aprovados: de_("aprovado").length,
    valorAprovado: somar(de_("aprovado"), (o) => reais(o.totalCentavos)),
    recusados: de_("recusado").length,
    cancelados: de_("cancelado").length,
    emAberto: emAberto.length,
    valorEmAberto: somar(emAberto, (o) => reais(o.totalCentavos)),
    orcamentos: lista.map((o) => ({ id: o.id, numero: o.numero, titulo: o.titulo, cliente: o.cliente.nomeFantasia || o.cliente.razaoSocial, status: o.status, data: o.data, total: reais(o.totalCentavos) })),
  };
}
