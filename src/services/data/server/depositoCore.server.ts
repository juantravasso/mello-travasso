import "server-only";
import { randomUUID } from "node:crypto";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { custoDaTransferencia } from "@/lib/estoque/rateio";
import { depositoSchema, movimentacaoSchema, transferenciaSchema } from "@/lib/validacao/estoque";
import type {
  Deposito,
  DepositoInput,
  MovimentacaoInput,
  LancamentoDeEstoque,
  NovaTransferenciaInput,
  ProdutoNoDeposito,
  TransferenciaDeposito,
  VisaoDeposito,
} from "@/types";
import {
  registrarMovimentoComTx,
  SaldoInsuficienteError,
} from "./estoqueCore.server";
import { ErroDeNegocio } from "./resultado.server";

// Regras do Depósito: o estoque central da empresa. Material comprado para o Depósito não é custo de projeto; passa a
// ser quando é transferido, ao valor da última compra. Recebe sempre o contexto que veio da SESSÃO.

export interface ContextoDeposito {
  empresaId: string;
  /** Nome de quem lança (fica no histórico do estoque). */
  nome: string;
}

/** O depósito padrão da empresa (criado se ainda não existir). */
export async function garantirDeposito(
  empresaId: string,
  tx: Prisma.TransactionClient | typeof prisma = prisma,
): Promise<string> {
  const padrao = await tx.obra.findFirst({ where: { empresaId, depositoPadrao: true }, select: { id: true } });
  if (padrao) return padrao.id;
  const algum = await tx.obra.findFirst({ where: { empresaId, ehDeposito: true }, orderBy: { criadoEm: "asc" }, select: { id: true } });
  const agora = new Date().toISOString();
  try {
    if (algum) {
      await tx.obra.update({ where: { id: algum.id }, data: { depositoPadrao: true, depositoInativo: false } });
      return algum.id;
    }
    const criado = await tx.obra.create({
      data: {
        empresaId,
        nome: "Depósito",
        cliente: "Interno",
        status: "em_andamento",
        dataInicio: agora.slice(0, 10),
        ehDeposito: true,
        depositoPadrao: true,
        criadoEm: agora,
        atualizadoEm: agora,
      },
      select: { id: true },
    });
    return criado.id;
  } catch (erro) {
    // Duas requisições criando ao mesmo tempo: o índice único parcial rejeita a segunda — usa a que ganhou.
    if (erro instanceof Prisma.PrismaClientKnownRequestError && erro.code === "P2002") {
      const vencedor = await tx.obra.findFirst({ where: { empresaId, depositoPadrao: true }, select: { id: true } });
      if (vencedor) return vencedor.id;
    }
    throw erro;
  }
}

export async function listarDepositos(empresaId: string): Promise<Deposito[]> {
  await garantirDeposito(empresaId);
  const registros = await prisma.obra.findMany({
    where: { empresaId, ehDeposito: true },
    orderBy: [{ depositoPadrao: "desc" }, { nome: "asc" }],
  });
  return registros.map((r) => ({ id: r.id, nome: r.nome, sigla: r.sigla ?? undefined, padrao: r.depositoPadrao, ativo: !r.depositoInativo }));
}

export async function salvarDeposito(ctx: ContextoDeposito, entrada: DepositoInput, id?: string): Promise<Deposito> {
  const parsed = depositoSchema.safeParse(entrada);
  if (!parsed.success) throw new ErroDeNegocio(parsed.error.issues[0]?.message ?? "Dados inválidos.");
  const d = parsed.data;
  const empresaId = ctx.empresaId;
  const atuais = await listarDepositos(empresaId);
  const atual = id ? atuais.find((x) => x.id === id) : undefined;
  if (id && !atual) throw new ErroDeNegocio("Depósito não encontrado.");
  if (atuais.some((x) => x.id !== id && x.nome.toLocaleLowerCase("pt-BR") === d.nome.toLocaleLowerCase("pt-BR"))) {
    throw new ErroDeNegocio(`Já existe o depósito ${d.nome}.`);
  }
  const padrao = d.padrao || Boolean(atual?.padrao);
  if (padrao && !d.ativo) throw new ErroDeNegocio("O depósito padrão não pode ser desativado. Escolha outro como padrão antes.");
  if (atual && atual.ativo && !d.ativo) {
    const comSaldo = await prisma.saldoEstoque.count({ where: { empresaId, obraId: atual.id, quantidade: { not: 0 } } });
    if (comSaldo) throw new ErroDeNegocio("Este depósito ainda tem saldo. Transfira os produtos antes de desativar.");
  }
  const agora = new Date().toISOString();
  const dados = { nome: d.nome, sigla: d.sigla || null, depositoPadrao: padrao, depositoInativo: !d.ativo, atualizadoEm: agora };
  const salvo = await prisma.$transaction(async (tx) => {
    if (padrao) await tx.obra.updateMany({ where: { empresaId, depositoPadrao: true, ...(id ? { id: { not: id } } : {}) }, data: { depositoPadrao: false } });
    if (id) return tx.obra.update({ where: { id }, data: dados });
    return tx.obra.create({
      data: { ...dados, empresaId, cliente: "Interno", status: "em_andamento", dataInicio: agora.slice(0, 10), ehDeposito: true, criadoEm: agora },
    });
  });
  return { id: salvo.id, nome: salvo.nome, sigla: salvo.sigla ?? undefined, padrao: salvo.depositoPadrao, ativo: !salvo.depositoInativo };
}

/** Saldo de cada produto em cada depósito: {produtoId: {depositoId: quantidade}}. */
export async function posicoes(empresaId: string): Promise<Record<string, Record<string, number>>> {
  const saldos = await prisma.saldoEstoque.findMany({ where: { empresaId, quantidade: { not: 0 }, obra: { ehDeposito: true } } });
  const mapa: Record<string, Record<string, number>> = {};
  for (const s of saldos) (mapa[s.produtoId] ??= {})[s.obraId] = s.quantidade;
  return mapa;
}

/** O depósito pedido (ativo e da empresa) ou, sem pedido, o padrão. */
async function depositoDe(tx: Prisma.TransactionClient, empresaId: string, id: string | undefined): Promise<string> {
  if (!id) return garantirDeposito(empresaId, tx);
  const d = await tx.obra.findFirst({ where: { id, empresaId, ehDeposito: true, depositoInativo: false }, select: { id: true } });
  if (!d) throw new ErroDeNegocio("Depósito não encontrado ou desativado.");
  return d.id;
}

/** Quanto de um produto está destinado a um projeto (o que foi menos o que voltou) e o valor médio com que foi. */
export async function destinadoAoProjeto(tx: Prisma.TransactionClient | typeof prisma, empresaId: string, produtoId: string, obraId: string) {
  const movimentos = await tx.movimentoEstoque.findMany({
    where: { empresaId, produtoId, obraId, tipo: { in: ["entrada", "saida"] } },
    select: { tipo: true, quantidade: true, valorUnitario: true },
  });
  let quantidade = 0;
  let entrou = 0;
  let valor = 0;
  for (const m of movimentos) {
    quantidade += m.tipo === "entrada" ? m.quantidade : -m.quantidade;
    if (m.tipo === "entrada" && m.valorUnitario != null) {
      entrou += m.quantidade;
      valor += m.quantidade * m.valorUnitario;
    }
  }
  return { quantidade: Math.round(quantidade * 1000) / 1000, valorMedio: entrou > 0 ? valor / entrou : null };
}

interface CompraRegistrada {
  valorUnitario: number;
  dataCompra: string;
  fornecedor: string | null;
  produtoId: string | null;
}

/** Última compra de cada produto (itens de contas não canceladas), do mais recente para o mais antigo. */
export async function ultimasCompras(
  tx: Prisma.TransactionClient | typeof prisma,
  empresaId: string,
  produtoIds: string[],
): Promise<Map<string, CompraRegistrada>> {
  if (produtoIds.length === 0) return new Map();
  const itens = await tx.itemProduto.findMany({
    where: {
      empresaId,
      produtoId: { in: produtoIds },
      contaFinanceira: { status: { not: "cancelada" } },
    },
    orderBy: [{ dataCompra: "desc" }, { criadoEm: "desc" }],
    distinct: ["produtoId"],
    select: {
      produtoId: true,
      valorUnitario: true,
      dataCompra: true,
      fornecedor: true,
    },
  });
  const mapa = new Map<string, CompraRegistrada>();
  for (const i of itens) if (i.produtoId) mapa.set(i.produtoId, i);
  return mapa;
}

type Origem = ProdutoNoDeposito["origemDoValor"];

function valorUnitarioDe(
  compra: CompraRegistrada | undefined,
  custoMedio: number | null,
): { valor: number; origem: Origem } {
  if (compra) return { valor: compra.valorUnitario, origem: "ultima_compra" };
  if (custoMedio != null && custoMedio > 0)
    return { valor: custoMedio, origem: "custo_medio" };
  return { valor: 0, origem: "sem_valor" };
}

/**
 * Valor de um produto para lançar movimentações: o preço da última compra (item de conta não cancelada) ou, na falta
 * de compra, o custo médio. É o que faz o material entrar como gasto no projeto sem depender de quem digita.
 */
export async function valorDeReferencia(
  empresaId: string,
  produtoId: string,
): Promise<{ valor: number; origem: Origem } | null> {
  const produto = await prisma.produto.findFirst({ where: { id: produtoId, empresaId }, select: { custoMedio: true } });
  if (!produto) return null;
  const compra = (await ultimasCompras(prisma, empresaId, [produtoId])).get(produtoId);
  return valorUnitarioDe(compra, produto.custoMedio);
}

export async function visaoDoDeposito(
  empresaId: string,
): Promise<VisaoDeposito> {
  const depositoId = await garantirDeposito(empresaId);
  const [produtos, saldos] = await Promise.all([
    prisma.produto.findMany({ where: { empresaId }, orderBy: { nome: "asc" } }),
    prisma.saldoEstoque.findMany({
      where: { empresaId, quantidade: { not: 0 } },
    }),
  ]);
  const compras = await ultimasCompras(
    prisma,
    empresaId,
    produtos.map((p) => p.id),
  );
  const depositos = new Set((await listarDepositos(empresaId)).map((d) => d.id));

  const noDeposito = new Map<string, number>();
  const nosProjetos = new Map<
    string,
    { obraId: string; quantidade: number }[]
  >();
  for (const s of saldos) {
    if (depositos.has(s.obraId)) noDeposito.set(s.produtoId, (noDeposito.get(s.produtoId) ?? 0) + s.quantidade);
    else
      nosProjetos.set(s.produtoId, [
        ...(nosProjetos.get(s.produtoId) ?? []),
        { obraId: s.obraId, quantidade: s.quantidade },
      ]);
  }

  const linhas: ProdutoNoDeposito[] = produtos.map((p) => {
    const quantidade = noDeposito.get(p.id) ?? 0;
    const compra = compras.get(p.id);
    const { valor, origem } = valorUnitarioDe(compra, p.custoMedio);
    return {
      produtoId: p.id,
      nome: p.nome,
      unidade: p.unidade ?? undefined,
      categoria: p.categoria ?? undefined,
      estoqueMinimo: p.estoqueMinimo ?? undefined,
      quantidade,
      nosProjetos: (nosProjetos.get(p.id) ?? []).sort(
        (a, b) => b.quantidade - a.quantidade,
      ),
      ultimaCompra: compra
        ? {
            valorUnitario: compra.valorUnitario,
            data: compra.dataCompra,
            fornecedor: compra.fornecedor ?? undefined,
          }
        : undefined,
      valorUnitario: valor,
      valorEmEstoque: custoDaTransferencia(quantidade, valor),
      origemDoValor: origem,
      abaixoDoMinimo: p.estoqueMinimo != null && quantidade < p.estoqueMinimo,
    };
  });

  const comSaldo = linhas.filter((l) => l.quantidade > 0);
  return {
    depositoId,
    produtos: linhas,
    valorTotalEmEstoque: custoDaTransferencia(
      1,
      comSaldo.reduce((s, l) => s + l.valorEmEstoque, 0),
    ),
    totalProdutos: comSaldo.length,
    semValor: comSaldo.filter((l) => l.origemDoValor === "sem_valor").length,
  };
}

interface Lancamento {
  produtoId: string;
  quantidade: number;
  observacao?: string;
}

/**
 * Destina um produto do depósito a um projeto (baixa no estoque e gasto do projeto) ou devolve a sobra. São dois
 * registros ligados pelo mesmo `transferenciaId`: o do depósito mexe no saldo, o do projeto é o consumo.
 */
async function destinarComTx(
  tx: Prisma.TransactionClient,
  ctx: ContextoDeposito,
  p: Lancamento & { obraId: string; depositoId?: string; sentido: "para_projeto" | "devolucao" },
): Promise<TransferenciaDeposito> {
  const { produtoId, obraId, quantidade, observacao, sentido } = p;
  const produto = await tx.produto.findFirst({ where: { id: produtoId, empresaId: ctx.empresaId } });
  const obra = await tx.obra.findFirst({ where: { id: obraId, empresaId: ctx.empresaId } });
  if (!produto) throw new ErroDeNegocio("Produto não encontrado.");
  if (!obra) throw new ErroDeNegocio("Projeto não encontrado.");
  if (obra.ehDeposito) throw new ErroDeNegocio("Escolha um projeto: o Depósito é a origem ou o destino da transferência.");

  const depositoId = await depositoDe(tx, ctx.empresaId, p.depositoId);
  const compra = (await ultimasCompras(tx, ctx.empresaId, [produtoId])).get(produtoId);
  let { valor } = valorUnitarioDe(compra, produto.custoMedio);
  if (sentido === "devolucao") {
    // A sobra volta pelo valor com que saiu, e não pode passar do que está destinado ao projeto.
    const destinado = await destinadoAoProjeto(tx, ctx.empresaId, produtoId, obraId);
    if (quantidade > destinado.quantidade) {
      throw new ErroDeNegocio(`Este projeto tem ${destinado.quantidade} de ${produto.nome} para devolver.`);
    }
    valor = destinado.valorMedio ?? valor;
  }

  const transferenciaId = randomUUID();
  const base = { produtoId, quantidadeInformada: quantidade, valorUnitario: valor, origem: "transferencia" as const, transferenciaId, lancadoPor: ctx.nome, observacao };
  const ida = sentido === "para_projeto";
  const saida = await registrarMovimentoComTx(tx, ctx.empresaId, { ...base, obraId: ida ? depositoId : obraId, tipo: "saida" });
  await registrarMovimentoComTx(tx, ctx.empresaId, { ...base, obraId: ida ? obraId : depositoId, tipo: "entrada" });

  return {
    id: transferenciaId,
    produtoId,
    produtoNome: produto.nome,
    unidade: produto.unidade ?? undefined,
    obraId,
    sentido,
    quantidade,
    valorUnitario: valor,
    custo: custoDaTransferencia(quantidade, valor),
    lancadoPor: ctx.nome,
    observacao,
    criadoEm: saida.criadoEm,
  };
}

/** Erros de saldo viram mensagem; o banco é remoto, então a transação tem folga. */
async function emTransacao<T>(corpo: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
  try {
    return await prisma.$transaction(corpo, { timeout: 60_000, maxWait: 10_000 });
  } catch (erro) {
    if (erro instanceof SaldoInsuficienteError) throw new ErroDeNegocio(`Saldo insuficiente no depósito: há ${erro.saldoAtual} disponível.`);
    throw erro;
  }
}

export async function transferir(ctx: ContextoDeposito, entrada: NovaTransferenciaInput): Promise<TransferenciaDeposito> {
  const parsed = transferenciaSchema.safeParse(entrada);
  if (!parsed.success) throw new ErroDeNegocio(parsed.error.issues[0]?.message ?? "Dados inválidos.");
  return emTransacao((tx) => destinarComTx(tx, ctx, { ...parsed.data, sentido: parsed.data.sentido ?? "para_projeto" }));
}

/**
 * Movimenta um ou vários produtos de uma vez: entrada, saída, transferência entre depósitos, destinar a um projeto ou
 * devolver dele. Ou entram todos, ou nenhum.
 */
export async function movimentar(ctx: ContextoDeposito, entrada: MovimentacaoInput): Promise<number> {
  const parsed = movimentacaoSchema.safeParse(entrada);
  if (!parsed.success) throw new ErroDeNegocio(parsed.error.issues[0]?.message ?? "Dados inválidos.");
  const d = parsed.data;
  if (new Set(d.linhas.map((l) => l.produtoId)).size !== d.linhas.length) throw new ErroDeNegocio("Há produto repetido.");

  await emTransacao(async (tx) => {
    const ids = d.linhas.map((l) => l.produtoId);
    const produtos = await tx.produto.findMany({ where: { empresaId: ctx.empresaId, id: { in: ids } }, select: { id: true, nome: true, custoMedio: true } });
    if (produtos.length !== ids.length) throw new ErroDeNegocio("Produto não encontrado.");
    const depositoId = await depositoDe(tx, ctx.empresaId, d.depositoId);
    const destinoId = d.tipo === "transferencia" ? await depositoDe(tx, ctx.empresaId, d.destinoId) : undefined;
    if (d.tipo === "transferencia" && (!d.destinoId || destinoId === depositoId)) throw new ErroDeNegocio("Escolha um depósito de destino diferente.");
    if ((d.tipo === "destinar" || d.tipo === "devolver") && !d.obraId) throw new ErroDeNegocio("Escolha o projeto.");
    const compras = await ultimasCompras(tx, ctx.empresaId, ids);

    for (const linha of d.linhas) {
      const lancamento = { ...linha, observacao: d.observacao };
      if (d.tipo === "destinar" || d.tipo === "devolver") {
        await destinarComTx(tx, ctx, { ...lancamento, obraId: d.obraId!, depositoId, sentido: d.tipo === "destinar" ? "para_projeto" : "devolucao" });
        continue;
      }
      const base = { produtoId: linha.produtoId, quantidadeInformada: linha.quantidade, observacao: d.observacao, lancadoPor: ctx.nome };
      if (d.tipo === "transferencia") {
        const par = { ...base, origem: "entre_depositos" as const, transferenciaId: randomUUID() };
        await registrarMovimentoComTx(tx, ctx.empresaId, { ...par, obraId: depositoId, tipo: "saida" });
        await registrarMovimentoComTx(tx, ctx.empresaId, { ...par, obraId: destinoId!, tipo: "entrada" });
        continue;
      }
      const { valor, origem } = valorUnitarioDe(compras.get(linha.produtoId), produtos.find((p) => p.id === linha.produtoId)!.custoMedio);
      await registrarMovimentoComTx(tx, ctx.empresaId, {
        ...base,
        obraId: depositoId,
        tipo: d.tipo,
        origem: "manual",
        valorUnitario: origem === "sem_valor" ? undefined : valor,
      });
    }
  });
  return d.linhas.length;
}

/** Livro de movimentações (para a tela e o histórico de um produto), do mais novo para o mais antigo. */
export async function livroDeEstoque(empresaId: string, filtro: { de?: string; ate?: string; produtoId?: string }): Promise<LancamentoDeEstoque[]> {
  const registros = await prisma.movimentoEstoque.findMany({
    where: {
      empresaId,
      produtoId: filtro.produtoId,
      criadoEm: { ...(filtro.de ? { gte: filtro.de } : {}), ...(filtro.ate ? { lte: `${filtro.ate}T23:59:59.999Z` } : {}) },
    },
    orderBy: { criadoEm: "desc" },
    take: 500,
    include: { produto: { select: { nome: true, unidade: true } }, obra: { select: { nome: true, ehDeposito: true } } },
  });
  return registros.map((m) => ({
    id: m.id,
    produtoId: m.produtoId,
    produtoNome: m.produto.nome,
    unidade: m.produto.unidade ?? undefined,
    local: m.obra.nome,
    ehDeposito: m.obra.ehDeposito,
    tipo: m.tipo,
    origem: m.origem as LancamentoDeEstoque["origem"],
    quantidade: m.quantidade,
    valorUnitario: m.valorUnitario ?? undefined,
    lancadoPor: m.lancadoPor,
    observacao: m.observacao ?? undefined,
    criadoEm: m.criadoEm,
  }));
}

/** Linhas de transferência que mexem num projeto (a do lado do Depósito é a mesma transferência vista ao contrário). */
async function movimentosDeTransferencia(
  empresaId: string,
  filtro: { obraId?: string; produtoId?: string },
  limite?: number,
) {
  const registros = await prisma.movimentoEstoque.findMany({
    where: {
      empresaId,
      origem: "transferencia",
      // Só o lado do projeto: a entrada na ida e a saída na devolução.
      obra: { ehDeposito: false },
      obraId: filtro.obraId,
      produtoId: filtro.produtoId,
    },
    orderBy: { criadoEm: "desc" },
    take: limite,
    include: { produto: { select: { nome: true, unidade: true } } },
  });
  return registros;
}

export async function historicoDeTransferencias(
  empresaId: string,
  filtro: { obraId?: string; produtoId?: string } = {},
  limite = 200,
): Promise<TransferenciaDeposito[]> {
  const registros = await movimentosDeTransferencia(empresaId, filtro, limite);
  return registros.map((m) => {
    const valorUnitario = m.valorUnitario ?? 0;
    return {
      // O lado do projeto basta: entrada = ida, saída = devolução.
      id: m.transferenciaId ?? m.id,
      produtoId: m.produtoId,
      produtoNome: m.produto.nome,
      unidade: m.produto.unidade ?? undefined,
      obraId: m.obraId,
      sentido:
        m.tipo === "entrada"
          ? ("para_projeto" as const)
          : ("devolucao" as const),
      quantidade: m.quantidade,
      valorUnitario,
      custo: custoDaTransferencia(m.quantidade, valorUnitario),
      lancadoPor: m.lancadoPor,
      observacao: m.observacao ?? undefined,
      criadoEm: m.criadoEm,
    };
  });
}

/** Gasto de cada projeto com material do estoque: o que veio do Depósito (menos o que voltou) e as entradas lançadas à mão. */
export async function custosTransferidosPorProjeto(
  empresaId: string,
): Promise<Record<string, number>> {
  const registros = await movimentosDeTransferencia(empresaId, {});
  const centavos: Record<string, number> = {};
  for (const m of registros) {
    const custo = Math.round(
      custoDaTransferencia(m.quantidade, m.valorUnitario ?? 0) * 100,
    );
    centavos[m.obraId] =
      (centavos[m.obraId] ?? 0) + (m.tipo === "entrada" ? custo : -custo);
  }
  // Entrada lançada à mão no estoque do projeto (sem conta por trás) também é gasto dele, ao valor da última compra.
  const manuais = await prisma.movimentoEstoque.findMany({
    where: { empresaId, origem: "manual", tipo: "entrada", obra: { ehDeposito: false }, valorUnitario: { not: null } },
    select: { obraId: true, quantidade: true, valorUnitario: true },
  });
  for (const m of manuais) {
    centavos[m.obraId] = (centavos[m.obraId] ?? 0) + Math.round(custoDaTransferencia(m.quantidade, m.valorUnitario ?? 0) * 100);
  }
  return Object.fromEntries(
    Object.entries(centavos).map(([obraId, c]) => [obraId, c / 100]),
  );
}
