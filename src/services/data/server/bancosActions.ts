"use server";

import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { exigirGestaoAction, exigirGestaoEscritaAction } from "@/lib/auth/dal";
import { ACESSO } from "@/lib/auth/modulos";
import { deCentavos } from "@/lib/centavos";
import { montarExtrato, saldoDaConta, TIPOS_CONTA_BANCARIA, type TipoContaBancaria } from "@/lib/erp/bancos";
import type {
  ExtratoBancario,
  MovimentoBancarioInput,
  OpcoesDeContaBancaria,
  PainelBancos,
  ResultadoAction,
  SalvarContaBancariaInput,
  TransferenciaInput,
} from "@/types";
import { contaAtiva, estornarMovimentoBancarioDaEmpresa, lancarMovimentoBancarioDaEmpresa, linhasPorConta, salvarContaBancariaDaEmpresa, transferirEntreContasDaEmpresa } from "./bancosCore.server";
import { ErroDeNegocio, executar } from "./resultado.server";

const dia = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Data inválida.");
const valor = z.number().positive("Informe o valor.").max(100_000_000);

const contaSchema = z
  .object({
    id: z.string().uuid().optional(),
    nome: z.string().trim().min(2, "Dê um nome à conta.").max(60),
    tipo: z.enum(TIPOS_CONTA_BANCARIA.map((t) => t.chave) as [TipoContaBancaria, ...TipoContaBancaria[]]),
    banco: z.string().trim().max(60).optional(),
    agencia: z.string().trim().max(20).optional(),
    numero: z.string().trim().max(30).optional(),
    saldoInicial: z.number().min(-100_000_000).max(100_000_000),
    dataSaldoInicial: dia,
    ativa: z.boolean().optional(),
    formas: z.array(z.string().trim().min(1).max(100)).max(50),
  })
  .strict();

const movimentoSchema = z
  .object({
    tipo: z.enum(["entrada", "saida"]),
    contaBancariaId: z.string().uuid("Escolha a conta."),
    valor,
    data: dia,
    descricao: z.string().trim().min(3, "Descreva o lançamento.").max(200),
    pessoa: z.string().trim().max(120).optional(),
    categoria: z.string().trim().min(1, "Escolha a conta do plano de contas.").max(100),
    obraId: z.string().uuid().optional(),
  })
  .strict();

const transferenciaSchema = z
  .object({ origemId: z.string().uuid("Escolha de onde sai."), destinoId: z.string().uuid("Escolha para onde vai."), valor, data: dia, descricao: z.string().trim().max(200).optional() })
  .strict();

function validar<T>(schema: z.ZodType<T>, entrada: unknown): T {
  const r = schema.safeParse(entrada);
  if (!r.success) throw new ErroDeNegocio(r.error.issues[0]?.message ?? "Dados inválidos.");
  return r.data;
}

const ver = () => exigirGestaoAction("bancos");
const mexer = () => exigirGestaoEscritaAction("bancos");


export async function carregarPainelBancos(): Promise<PainelBancos> {
  const sessao = await ver();
  const empresaId = sessao.empresaId;
  const [contas, linhas] = await Promise.all([
    prisma.contaBancaria.findMany({ where: { empresaId }, orderBy: [{ ativa: "desc" }, { nome: "asc" }], include: { formas: { select: { chave: true } } } }),
    linhasPorConta(empresaId),
  ]);
  const inicio = contas.filter((c) => c.ativa).map((c) => c.dataSaldoInicial).sort()[0];
  const semConta = inicio
    ? await prisma.contaFinanceira.findMany({
        where: { empresaId, status: "baixada", contaBancariaId: null, partesBaixa: { none: {} }, dataBaixa: { gte: inicio } },
        orderBy: { dataBaixa: "desc" },
        take: 100,
        select: { id: true, tipo: true, dataBaixa: true, descricao: true, favorecidoOuCliente: true, valorCentavos: true },
      })
    : [];
  return {
    dono: sessao.papel === "dono",
    contas: contas.map((c) => ({
      id: c.id,
      nome: c.nome,
      tipo: c.tipo as TipoContaBancaria,
      banco: c.banco,
      agencia: c.agencia,
      numero: c.numero,
      saldoInicial: deCentavos(c.saldoInicialCentavos),
      dataSaldoInicial: c.dataSaldoInicial,
      saldo: saldoDaConta(Number(c.saldoInicialCentavos), c.dataSaldoInicial, linhas.get(c.id) ?? []) / 100,
      ativa: c.ativa,
      formas: c.formas.map((f) => f.chave),
    })),
    semConta: semConta.map((s) => ({ id: s.id, tipo: s.tipo, data: s.dataBaixa!, descricao: s.descricao, pessoa: s.favorecidoOuCliente, valor: deCentavos(s.valorCentavos) })),
  };
}

export async function carregarExtrato(contaBancariaId: string, de: string, ate: string): Promise<ResultadoAction<ExtratoBancario>> {
  return executar(async () => {
    const sessao = await ver();
    validar(dia, de);
    validar(dia, ate);
    if (de > ate) throw new ErroDeNegocio("A data inicial é depois da final.");
    const conta = await prisma.contaBancaria.findFirst({ where: { id: contaBancariaId, empresaId: sessao.empresaId } });
    if (!conta) throw new ErroDeNegocio("Conta bancária não encontrada.");
    const linhas = (await linhasPorConta(sessao.empresaId, conta.id)).get(conta.id) ?? [];
    const conferidas = new Set((await prisma.conferenciaBancaria.findMany({ where: { empresaId: sessao.empresaId, contaBancariaId: conta.id }, select: { linhaId: true } })).map((c) => c.linhaId));
    const marcadas = linhas.map((l) => ({ ...l, conferido: conferidas.has(l.id) }));
    const inicial = Number(conta.saldoInicialCentavos);
    return {
      ...montarExtrato(inicial, conta.dataSaldoInicial, marcadas, de, ate),
      saldoConferido: saldoDaConta(inicial, conta.dataSaldoInicial, marcadas.filter((l) => l.conferido && l.data <= ate)),
    };
  });
}

/** Marca (ou desmarca) linhas do extrato como conferidas com o banco. Não muda saldo nem lançamento. */
export async function conferirExtrato(contaBancariaId: string, linhaIds: string[], conferido: boolean): Promise<ResultadoAction<null>> {
  return executar(async () => {
    const sessao = await mexer();
    const empresaId = sessao.empresaId;
    const ids = validar(z.array(z.string().uuid()).min(1).max(1000), linhaIds);
    const conta = await prisma.contaBancaria.findFirst({ where: { id: validar(z.string().uuid(), contaBancariaId), empresaId }, select: { id: true } });
    if (!conta) throw new ErroDeNegocio("Conta bancária não encontrada.");
    if (!conferido) {
      await prisma.conferenciaBancaria.deleteMany({ where: { empresaId, contaBancariaId: conta.id, linhaId: { in: ids } } });
      return null;
    }
    const doExtrato = new Set(((await linhasPorConta(empresaId, conta.id)).get(conta.id) ?? []).map((l) => l.id));
    const agora = new Date().toISOString();
    await prisma.conferenciaBancaria.createMany({
      data: ids.filter((id) => doExtrato.has(id)).map((linhaId) => ({ empresaId, contaBancariaId: conta.id, linhaId, conferidoPor: sessao.nome, conferidoEm: agora })),
      skipDuplicates: true,
    });
    return null;
  });
}

/** Cria ou altera uma conta. Só o dono: o saldo inicial muda o caixa da empresa. */
export async function salvarContaBancaria(entrada: SalvarContaBancariaInput): Promise<ResultadoAction<{ id: string }>> {
  return executar(async () => {
    const sessao = await mexer();
    if (sessao.papel !== "dono") throw new ErroDeNegocio("Só o dono da empresa cria ou altera contas bancárias.");
    return salvarContaBancariaDaEmpresa(sessao.empresaId, validar(contaSchema, entrada));
  });
}

/** Entrada ou saída direto no banco: nasce como lançamento já baixado, e assim entra no DRE e no custo do projeto. */
export async function lancarMovimentoBancario(entrada: MovimentoBancarioInput): Promise<ResultadoAction<null>> {
  return executar(async () => {
    const sessao = await mexer();
    await lancarMovimentoBancarioDaEmpresa({ empresaId: sessao.empresaId, nome: sessao.nome }, validar(movimentoSchema, entrada));
    return null;
  });
}

export async function transferirEntreContas(entrada: TransferenciaInput): Promise<ResultadoAction<null>> {
  return executar(async () => {
    const sessao = await mexer();
    await transferirEntreContasDaEmpresa({ empresaId: sessao.empresaId, nome: sessao.nome }, validar(transferenciaSchema, entrada));
    return null;
  });
}

/** Desfaz uma entrada, saída ou transferência lançada aqui. Nada é apagado: fica cancelada no histórico. */
export async function estornarMovimentoBancario(id: string, tipo: "entrada" | "saida" | "transferencia"): Promise<ResultadoAction<null>> {
  return executar(async () => {
    const sessao = await mexer();
    validar(z.string().uuid(), id);
    await estornarMovimentoBancarioDaEmpresa({ empresaId: sessao.empresaId, nome: sessao.nome }, id, tipo);
    return null;
  });
}

/** Coloca numa conta uma baixa que ficou sem ela. */
export async function definirContaDaBaixa(contaFinanceiraId: string, contaBancariaId: string): Promise<ResultadoAction<null>> {
  return executar(async () => {
    const sessao = await mexer();
    validar(z.string().uuid(), contaFinanceiraId);
    validar(z.string().uuid(), contaBancariaId);
    const empresaId = sessao.empresaId;
    const lancamento = await prisma.contaFinanceira.findFirst({ where: { id: contaFinanceiraId, empresaId, status: "baixada", contaBancariaId: null, partesBaixa: { none: {} } }, select: { dataBaixa: true } });
    if (!lancamento?.dataBaixa) throw new ErroDeNegocio("Lançamento não encontrado ou já com conta.");
    const conta = await contaAtiva(empresaId, contaBancariaId, lancamento.dataBaixa);
    await prisma.contaFinanceira.updateMany({ where: { id: contaFinanceiraId, empresaId, contaBancariaId: null }, data: { contaBancariaId: conta.id, atualizadoEm: new Date().toISOString() } });
    return null;
  });
}

/** Nomes das contas (sem saldo) para quem dá baixa escolher. */
export async function listarContasParaBaixa(): Promise<OpcoesDeContaBancaria> {
  const sessao = await exigirGestaoAction(...ACESSO.contasPagarEscrever, ...ACESSO.contasReceberEscrever, "bancos");
  const contas = await prisma.contaBancaria.findMany({
    where: { empresaId: sessao.empresaId, ativa: true },
    orderBy: { nome: "asc" },
    select: { id: true, nome: true, formas: { select: { chave: true } } },
  });
  return {
    contas: contas.map((c) => ({ id: c.id, nome: c.nome })),
    padraoPorForma: Object.fromEntries(contas.flatMap((c) => c.formas.map((f) => [f.chave, c.id]))),
  };
}
