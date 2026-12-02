import { z } from "zod";
import { tipoPessoaDoDocumento } from "@/lib/documento";

const dataIso = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Data inválida");
const texto = (max: number) => z.string().trim().max(max).optional();

const camposCliente = {
  dataCadastro: dataIso.optional(),
  documento: z
    .string()
    .trim()
    .min(1, "Informe o CPF ou CNPJ")
    .refine((d) => tipoPessoaDoDocumento(d) !== null, "CPF ou CNPJ inválido. Confira os números."),
  razaoSocial: z.string().trim().min(1, "Informe a razão social ou o nome").max(200),
  nomeFantasia: texto(200),
  aniversario: dataIso.optional(),
  indicativoIE: z.enum(["contribuinte", "isento", "nao_contribuinte"]).optional(),
  inscricaoEstadual: texto(30),
  inscricaoMunicipal: texto(30),
  unidadeNegocio: texto(100),
  moeda: z.enum(["BRL", "USD", "EUR"]).optional(),
  contato: texto(120),
  grupo: texto(100),
  conceito: texto(100),
  cep: texto(10),
  logradouro: texto(200),
  numero: texto(20),
  complemento: texto(100),
  bairro: texto(100),
  cidade: texto(100),
  estado: z.string().trim().length(2, "Use a sigla do estado, com 2 letras").optional(),
  referencia: texto(200),
  telefone: texto(30),
  fax: texto(30),
  email: z.string().trim().email("E-mail inválido").max(180).optional(),
  tipoEmail: z.enum(["diversos", "financeiro", "cobranca", "nfe"]).optional(),
  recebeEmailAutomatico: z.boolean().optional(),
  observacao: texto(2000),
};

export const novoClienteSchema = z.object(camposCliente).strict();
export const atualizarClienteSchema = z.object(camposCliente).partial().strict();
