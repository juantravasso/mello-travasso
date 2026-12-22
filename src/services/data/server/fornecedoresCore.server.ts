import "server-only";
import { prisma } from "@/lib/prisma";
import { novoFornecedorSchema } from "@/lib/validacao/fornecedores";
import type { Fornecedor, NovoFornecedorInput } from "@/types";
import { normalizarDocumento } from "@/lib/documento";
import { ErroDeNegocio } from "./resultado.server";

// Regras do cadastro de fornecedores, sem sessão: a tela e o assistente do WhatsApp passam a empresa.

export type FornecedorRegistro = {
  id: string;
  nome: string;
  documento: string | null;
  telefone: string | null;
  email: string | null;
  cep: string | null;
  logradouro: string | null;
  numero: string | null;
  complemento: string | null;
  bairro: string | null;
  cidade: string | null;
  estado: string | null;
  observacao: string | null;
  codigo: number | null;
  nomeFantasia: string | null;
  situacaoReceita: string | null;
  ativo: boolean;
  criadoEm: string;
  atualizadoEm: string;
};

export function paraFornecedor(registro: FornecedorRegistro): Fornecedor {
  return {
    id: registro.id,
    nome: registro.nome,
    documento: registro.documento ?? undefined,
    telefone: registro.telefone ?? undefined,
    email: registro.email ?? undefined,
    cep: registro.cep ?? undefined,
    logradouro: registro.logradouro ?? undefined,
    numero: registro.numero ?? undefined,
    complemento: registro.complemento ?? undefined,
    bairro: registro.bairro ?? undefined,
    cidade: registro.cidade ?? undefined,
    estado: registro.estado ?? undefined,
    observacao: registro.observacao ?? undefined,
    codigo: registro.codigo ?? undefined,
    nomeFantasia: registro.nomeFantasia ?? undefined,
    situacaoReceita: registro.situacaoReceita ?? undefined,
    ativo: registro.ativo,
    criadoEm: registro.criadoEm,
    atualizadoEm: registro.atualizadoEm,
  };
}

export function paraDados<T extends { documento?: string }>(input: T) {
  return { ...input, documento: normalizarDocumento(input.documento) };
}

/** Cadastra (ou, com id, substitui) o fornecedor da empresa. Recusa CNPJ/CPF repetido. */
export async function salvarFornecedorDaEmpresa(empresaId: string, input: NovoFornecedorInput, id?: string): Promise<Fornecedor> {
  const parsed = novoFornecedorSchema.safeParse(input);
  if (!parsed.success) throw new ErroDeNegocio(parsed.error.issues[0]?.message ?? "Dados inválidos.");
  const d = parsed.data;
  const documento = normalizarDocumento(d.documento) ?? null;
  if (documento) {
    const outro = await prisma.fornecedor.findFirst({ where: { empresaId: empresaId, documento, id: id ? { not: id } : undefined }, select: { nome: true } });
    if (outro) throw new ErroDeNegocio(`Este CNPJ/CPF já é do fornecedor "${outro.nome}".`);
  }
  const dados = {
    nome: d.nome,
    documento,
    nomeFantasia: d.nomeFantasia || null,
    situacaoReceita: d.situacaoReceita || null,
    ativo: d.ativo ?? true,
    telefone: d.telefone || null,
    email: d.email || null,
    cep: d.cep || null,
    logradouro: d.logradouro || null,
    numero: d.numero || null,
    complemento: d.complemento || null,
    bairro: d.bairro || null,
    cidade: d.cidade || null,
    estado: d.estado || null,
    observacao: d.observacao || null,
    atualizadoEm: new Date().toISOString(),
  };
  if (!id) return paraFornecedor(await prisma.fornecedor.create({ data: { ...dados, empresaId: empresaId, criadoEm: dados.atualizadoEm } }));
  const { count } = await prisma.fornecedor.updateMany({ where: { id, empresaId: empresaId }, data: dados });
  if (count === 0) throw new ErroDeNegocio("Fornecedor não encontrado.");
  return paraFornecedor(await prisma.fornecedor.findFirstOrThrow({ where: { id, empresaId: empresaId } }));
}
