import { z } from "zod";

const data = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Data inválida");
const dinheiro = z.number().nonnegative().max(1_000_000_000);
const texto = (max: number) => z.string().trim().max(max).optional();

export const orcamentoSchema = z
  .object({
    clienteId: z.string().uuid("Escolha o cliente."),
    data,
    validadeAte: data,
    titulo: z.string().trim().min(3, "Diga qual é o serviço.").max(120),
    endereco: texto(200),
    itens: z
      .array(
        z
          .object({
            tipo: z.enum(["servico", "material"]),
            produtoId: z.string().uuid().optional(),
            descricao: z.string().trim().min(1, "Descreva cada linha.").max(300),
            unidade: texto(20),
            quantidade: z.number().positive("A quantidade precisa ser maior que zero").max(1_000_000),
            valorUnitario: dinheiro,
          })
          .strict(),
      )
      .min(1, "Adicione ao menos uma linha.")
      .max(200),
    desconto: dinheiro,
    condicoes: texto(1000),
    prazo: texto(200),
    observacao: texto(2000),
  })
  .strict();

export const aprovacaoSchema = z
  .object({
    projeto: z.union([z.object({ nome: z.string().trim().min(2, "Dê um nome ao projeto.").max(120) }).strict(), z.object({ obraId: z.string().uuid() }).strict()]),
    parcelas: z.array(z.object({ valor: z.number().positive().max(1_000_000_000), dataVencimento: data }).strict()).min(1).max(60),
  })
  .strict();

export const respostaSchema = z.enum(["enviado", "recusado", "cancelado", "rascunho"]);
