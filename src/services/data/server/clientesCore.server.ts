import "server-only";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { normalizarDocumento, tipoPessoaDoDocumento } from "@/lib/documento";
import { atualizarClienteSchema, novoClienteSchema } from "@/lib/validacao/clientes";
import type { Cliente, IndicativoIE, MoedaCliente, NovoClienteInput, TipoEmailCliente, TipoPessoaCliente } from "@/types";
import { ErroDeNegocio } from "./resultado.server";

// Regras do cadastro de clientes, sem sessão: a tela (clientesActions) e o assistente do WhatsApp passam a empresa.

export type ClienteRegistro = Prisma.ClienteGetPayload<Record<string, never>>;

const opcional = (v: string | null) => v ?? undefined;

export function paraCliente(r: ClienteRegistro): Cliente {
  return {
    id: r.id,
    codigo: r.codigo,
    dataCadastro: r.dataCadastro,
    tipoPessoa: r.tipoPessoa as TipoPessoaCliente,
    documento: r.documento,
    razaoSocial: r.razaoSocial,
    nomeFantasia: opcional(r.nomeFantasia),
    aniversario: opcional(r.aniversario),
    indicativoIE: (r.indicativoIE as IndicativoIE | null) ?? undefined,
    inscricaoEstadual: opcional(r.inscricaoEstadual),
    inscricaoMunicipal: opcional(r.inscricaoMunicipal),
    unidadeNegocio: opcional(r.unidadeNegocio),
    moeda: r.moeda as MoedaCliente,
    contato: opcional(r.contato),
    grupo: opcional(r.grupo),
    conceito: opcional(r.conceito),
    cep: opcional(r.cep),
    logradouro: opcional(r.logradouro),
    numero: opcional(r.numero),
    complemento: opcional(r.complemento),
    bairro: opcional(r.bairro),
    cidade: opcional(r.cidade),
    estado: opcional(r.estado),
    referencia: opcional(r.referencia),
    telefone: opcional(r.telefone),
    fax: opcional(r.fax),
    email: opcional(r.email),
    tipoEmail: (r.tipoEmail as TipoEmailCliente | null) ?? undefined,
    recebeEmailAutomatico: r.recebeEmailAutomatico,
    observacao: opcional(r.observacao),
    criadoEm: r.criadoEm,
    atualizadoEm: r.atualizadoEm,
  };
}

/** Campos de texto vazios viram null (limpam o valor); documento, CEP e telefones só com dígitos; UF em maiúsculas. */
export function paraDados<T extends Record<string, unknown>>(entrada: T) {
  const dados: Record<string, unknown> = { ...entrada };
  for (const campo of ["documento", "cep", "telefone", "fax"]) {
    if (campo in dados) dados[campo] = normalizarDocumento(dados[campo] as string | undefined) ?? null;
  }
  if (typeof dados.estado === "string") dados.estado = dados.estado.toUpperCase();
  for (const [k, v] of Object.entries(dados)) if (v === "") dados[k] = null;
  return dados;
}

export const primeiroErro = (e: { issues: { message: string }[] }) => new ErroDeNegocio(e.issues[0]?.message ?? "Dados inválidos.");

export const hoje = () => new Date().toLocaleDateString("sv-SE", { timeZone: "America/Sao_Paulo" });

export function erroDeUnicidade(e: unknown): "codigo" | "documento" | null {
  if (!(e instanceof Prisma.PrismaClientKnownRequestError) || e.code !== "P2002") return null;
  const alvo = JSON.stringify(e.meta?.target ?? "");
  return alvo.includes("documento") ? "documento" : alvo.includes("codigo") ? "codigo" : null;
}

/** Cria o cliente da empresa. CPF/CNPJ obrigatório, válido e único; código sequencial. */
export async function criarClienteDaEmpresa(empresaId: string, input: NovoClienteInput): Promise<Cliente> {
  const parsed = novoClienteSchema.safeParse(input);
  if (!parsed.success) throw primeiroErro(parsed.error);
  const dados = paraDados(parsed.data) as Record<string, unknown> & { documento: string };
  const tipoPessoa = tipoPessoaDoDocumento(dados.documento) as TipoPessoaCliente;

  const existente = await prisma.cliente.findFirst({ where: { empresaId, documento: dados.documento }, select: { razaoSocial: true, codigo: true } });
  if (existente) throw new ErroDeNegocio(`Já existe um cliente com este CPF/CNPJ: ${existente.razaoSocial} (código ${existente.codigo}).`);

  const agora = new Date().toISOString();
  // O código é o maior da empresa + 1. Duas criações ao mesmo tempo disputam o mesmo número: a que perder tenta de novo.
  for (let tentativa = 0; tentativa < 5; tentativa++) {
    const maior = await prisma.cliente.aggregate({ where: { empresaId }, _max: { codigo: true } });
    try {
      const registro = await prisma.cliente.create({
        data: {
          ...(dados as Prisma.ClienteUncheckedCreateInput),
          empresaId,
          codigo: (maior._max.codigo ?? 0) + 1,
          tipoPessoa,
          dataCadastro: parsed.data.dataCadastro ?? hoje(),
          criadoEm: agora,
          atualizadoEm: agora,
        },
      });
      return paraCliente(registro);
    } catch (e) {
      const motivo = erroDeUnicidade(e);
      if (motivo === "documento") throw new ErroDeNegocio("Já existe um cliente com este CPF/CNPJ.");
      if (motivo !== "codigo") throw e;
    }
  }
  throw new ErroDeNegocio("Não consegui gerar o código do cliente agora. Tente de novo.");
}

/** Altera só os campos enviados do cliente da empresa. CPF/CNPJ continua único. */
export async function atualizarClienteDaEmpresa(empresaId: string, id: string, input: Partial<NovoClienteInput>): Promise<Cliente> {
  const parsed = atualizarClienteSchema.safeParse(input);
  if (!parsed.success) throw primeiroErro(parsed.error);
  const dados = paraDados(parsed.data) as Record<string, unknown> & { documento?: string };

  const atual = await prisma.cliente.findFirst({ where: { id, empresaId: empresaId }, select: { id: true } });
  if (!atual) throw new ErroDeNegocio("Cliente não encontrado.");
  if (dados.documento) {
    const outro = await prisma.cliente.findFirst({ where: { empresaId: empresaId, documento: dados.documento, NOT: { id } }, select: { razaoSocial: true, codigo: true } });
    if (outro) throw new ErroDeNegocio(`Já existe um cliente com este CPF/CNPJ: ${outro.razaoSocial} (código ${outro.codigo}).`);
    (dados as Record<string, unknown>).tipoPessoa = tipoPessoaDoDocumento(dados.documento);
  }
  try {
    await prisma.cliente.updateMany({ where: { id, empresaId: empresaId }, data: { ...(dados as Prisma.ClienteUncheckedUpdateManyInput), atualizadoEm: new Date().toISOString() } });
  } catch (e) {
    if (erroDeUnicidade(e) === "documento") throw new ErroDeNegocio("Já existe um cliente com este CPF/CNPJ.");
    throw e;
  }
  return paraCliente(await prisma.cliente.findFirstOrThrow({ where: { id, empresaId: empresaId } }));
}
