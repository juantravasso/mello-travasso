"use server";

import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { exigirGestaoAction, exigirGestaoEscritaAction } from "@/lib/auth/dal";
import { ACESSO } from "@/lib/auth/modulos";
import { normalizarDocumento, tipoPessoaDoDocumento } from "@/lib/documento";
import { atualizarClienteSchema, novoClienteSchema } from "@/lib/validacao/clientes";
import type { Cliente, FiltrosCliente, IndicativoIE, MoedaCliente, NovoClienteInput, OpcoesClientes, ResultadoAction, TipoEmailCliente, TipoPessoaCliente } from "@/types";
import { ErroDeNegocio, executar } from "./resultado.server";

// Cadastro de clientes. Regras: CPF/CNPJ obrigatório, válido e único na empresa; código sequencial por empresa; tudo
// escopado à empresa da sessão. Documento, CEP e telefones ficam só com dígitos (a tela formata), para a busca achar
// "21988050345" mesmo que a pessoa tenha digitado "(21) 98805-0345".

type ClienteRegistro = Prisma.ClienteGetPayload<Record<string, never>>;

const opcional = (v: string | null) => v ?? undefined;

function paraCliente(r: ClienteRegistro): Cliente {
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
function paraDados<T extends Record<string, unknown>>(entrada: T) {
  const dados: Record<string, unknown> = { ...entrada };
  for (const campo of ["documento", "cep", "telefone", "fax"]) {
    if (campo in dados) dados[campo] = normalizarDocumento(dados[campo] as string | undefined) ?? null;
  }
  if (typeof dados.estado === "string") dados.estado = dados.estado.toUpperCase();
  for (const [k, v] of Object.entries(dados)) if (v === "") dados[k] = null;
  return dados;
}

const primeiroErro = (e: { issues: { message: string }[] }) => new ErroDeNegocio(e.issues[0]?.message ?? "Dados inválidos.");

const hoje = () => new Date().toLocaleDateString("sv-SE", { timeZone: "America/Sao_Paulo" });

function condicaoDaBusca(busca: string): Prisma.ClienteWhereInput[] {
  // Cada palavra precisa aparecer em algum campo (E entre palavras, OU entre campos): "silva caxias" acha o cliente
  // Silva de Duque de Caxias. Palavra só com números também procura em CPF/CNPJ, CEP, telefones e código.
  return busca
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 6)
    .map((palavra) => {
      const contem = (campo: keyof Prisma.ClienteWhereInput) => ({ [campo]: { contains: palavra, mode: "insensitive" } }) as Prisma.ClienteWhereInput;
      const ou: Prisma.ClienteWhereInput[] = [
        ...(["razaoSocial", "nomeFantasia", "contato", "email", "grupo", "unidadeNegocio", "conceito", "logradouro", "numero", "complemento", "bairro", "cidade", "estado", "referencia", "inscricaoEstadual", "inscricaoMunicipal", "observacao"] as const).map(contem),
      ];
      const digitos = palavra.replace(/\D/g, "");
      if (digitos) {
        ou.push({ documento: { contains: digitos } }, { cep: { contains: digitos } }, { telefone: { contains: digitos } }, { fax: { contains: digitos } });
        if (digitos.length <= 9) ou.push({ codigo: Number(digitos) });
      }
      return { OR: ou };
    });
}

export async function listarClientes(filtros?: FiltrosCliente): Promise<Cliente[]> {
  const sessao = await exigirGestaoAction(...ACESSO.clientesLer);
  const igual = (v?: string) => (v ? { equals: v, mode: "insensitive" as const } : undefined);
  const registros = await prisma.cliente.findMany({
    where: {
      empresaId: sessao.empresaId,
      ...(filtros?.tipoPessoa ? { tipoPessoa: filtros.tipoPessoa } : {}),
      ...(filtros?.estado ? { estado: filtros.estado.toUpperCase() } : {}),
      ...(filtros?.cidade ? { cidade: igual(filtros.cidade) } : {}),
      ...(filtros?.grupo ? { grupo: igual(filtros.grupo) } : {}),
      ...(filtros?.unidadeNegocio ? { unidadeNegocio: igual(filtros.unidadeNegocio) } : {}),
      ...(filtros?.conceito ? { conceito: igual(filtros.conceito) } : {}),
      ...(filtros?.indicativoIE ? { indicativoIE: filtros.indicativoIE } : {}),
      ...(filtros?.moeda ? { moeda: filtros.moeda } : {}),
      ...(filtros?.recebeEmailAutomatico !== undefined ? { recebeEmailAutomatico: filtros.recebeEmailAutomatico } : {}),
      ...(filtros?.busca?.trim() ? { AND: condicaoDaBusca(filtros.busca) } : {}),
    },
    orderBy: { razaoSocial: "asc" },
    take: 1000,
  });
  return registros.map(paraCliente);
}

export async function obterClientePorId(id: string): Promise<Cliente | null> {
  const sessao = await exigirGestaoAction(...ACESSO.clientesLer);
  const registro = await prisma.cliente.findFirst({ where: { id, empresaId: sessao.empresaId } });
  return registro ? paraCliente(registro) : null;
}

/** Valores já usados (cidade, grupo, unidade de negócio, conceito) para os filtros e as sugestões dos campos. */
export async function listarOpcoesClientes(): Promise<OpcoesClientes> {
  const sessao = await exigirGestaoAction(...ACESSO.clientesLer);
  const linhas = await prisma.cliente.findMany({ where: { empresaId: sessao.empresaId }, select: { cidade: true, grupo: true, unidadeNegocio: true, conceito: true }, take: 5000 });
  const unicos = (valores: (string | null)[]) =>
    [...new Map(valores.filter((v): v is string => !!v?.trim()).map((v) => [v.trim().toLowerCase(), v.trim()])).values()].sort((a, b) => a.localeCompare(b, "pt-BR"));
  return {
    cidades: unicos(linhas.map((l) => l.cidade)),
    grupos: unicos(linhas.map((l) => l.grupo)),
    unidadesNegocio: unicos(linhas.map((l) => l.unidadeNegocio)),
    conceitos: unicos(linhas.map((l) => l.conceito)),
  };
}

function erroDeUnicidade(e: unknown): "codigo" | "documento" | null {
  if (!(e instanceof Prisma.PrismaClientKnownRequestError) || e.code !== "P2002") return null;
  const alvo = JSON.stringify(e.meta?.target ?? "");
  return alvo.includes("documento") ? "documento" : alvo.includes("codigo") ? "codigo" : null;
}

export async function criarCliente(input: NovoClienteInput): Promise<ResultadoAction<Cliente>> {
  return executar(async () => {
    const sessao = await exigirGestaoEscritaAction(...ACESSO.clientesCriar);
    const parsed = novoClienteSchema.safeParse(input);
    if (!parsed.success) throw primeiroErro(parsed.error);
    const dados = paraDados(parsed.data) as Record<string, unknown> & { documento: string };
    const tipoPessoa = tipoPessoaDoDocumento(dados.documento) as TipoPessoaCliente;

    const existente = await prisma.cliente.findFirst({ where: { empresaId: sessao.empresaId, documento: dados.documento }, select: { razaoSocial: true, codigo: true } });
    if (existente) throw new ErroDeNegocio(`Já existe um cliente com este CPF/CNPJ: ${existente.razaoSocial} (código ${existente.codigo}).`);

    const agora = new Date().toISOString();
    // O código é o maior da empresa + 1. Duas criações ao mesmo tempo disputam o mesmo número: a que perder tenta de novo.
    for (let tentativa = 0; tentativa < 5; tentativa++) {
      const maior = await prisma.cliente.aggregate({ where: { empresaId: sessao.empresaId }, _max: { codigo: true } });
      try {
        const registro = await prisma.cliente.create({
          data: {
            ...(dados as Prisma.ClienteUncheckedCreateInput),
            empresaId: sessao.empresaId,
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
  });
}

export async function atualizarCliente(id: string, input: Partial<NovoClienteInput>): Promise<ResultadoAction<Cliente>> {
  return executar(async () => {
    const sessao = await exigirGestaoEscritaAction(...ACESSO.clientesAlterar);
    const parsed = atualizarClienteSchema.safeParse(input);
    if (!parsed.success) throw primeiroErro(parsed.error);
    const dados = paraDados(parsed.data) as Record<string, unknown> & { documento?: string };

    const atual = await prisma.cliente.findFirst({ where: { id, empresaId: sessao.empresaId }, select: { id: true } });
    if (!atual) throw new ErroDeNegocio("Cliente não encontrado.");
    if (dados.documento) {
      const outro = await prisma.cliente.findFirst({ where: { empresaId: sessao.empresaId, documento: dados.documento, NOT: { id } }, select: { razaoSocial: true, codigo: true } });
      if (outro) throw new ErroDeNegocio(`Já existe um cliente com este CPF/CNPJ: ${outro.razaoSocial} (código ${outro.codigo}).`);
      (dados as Record<string, unknown>).tipoPessoa = tipoPessoaDoDocumento(dados.documento);
    }
    try {
      await prisma.cliente.updateMany({ where: { id, empresaId: sessao.empresaId }, data: { ...(dados as Prisma.ClienteUncheckedUpdateManyInput), atualizadoEm: new Date().toISOString() } });
    } catch (e) {
      if (erroDeUnicidade(e) === "documento") throw new ErroDeNegocio("Já existe um cliente com este CPF/CNPJ.");
      throw e;
    }
    return paraCliente(await prisma.cliente.findFirstOrThrow({ where: { id, empresaId: sessao.empresaId } }));
  });
}
