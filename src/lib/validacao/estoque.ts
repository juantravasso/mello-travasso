import { z } from "zod";

const codigoDeBarras = z.string().trim().regex(/^[0-9A-Za-z\-.]{3,48}$/, "Código de barras inválido.");
const digitos = (n: number, mensagem: string) => z.string().regex(new RegExp(`^\\d{${n}}$`), mensagem);
const cst = z.string().regex(/^\d{2,4}$/, "CST/CSOSN tem de 2 a 4 dígitos.");
const aliquota = z.number().min(0, "Alíquota não pode ser negativa.").max(100, "Alíquota vai até 100%.");

export const novoProdutoSchema = z
  .object({
    nome: z.string().trim().min(1, "Informe o nome do produto").max(200),
    sku: z.string().trim().max(80).optional(),
    categoria: z.string().trim().max(100).optional(),
    unidade: z.string().trim().max(20).optional(),
    estoqueMinimo: z.number().nonnegative().optional(),
    observacao: z.string().trim().max(2000).optional(),
    codigoBarras: codigoDeBarras.optional(),
    codigosBarrasExtras: z.array(codigoDeBarras).max(20).optional(),
    referencia: z.string().trim().max(80).optional(),
    tipo: z.string().trim().max(80).optional(),
    marca: z.string().trim().max(80).optional(),
    setor: z.string().trim().max(80).optional(),
    ativo: z.boolean().optional(),
    precoVenda: z.number().nonnegative().max(1_000_000_000).optional(),
    margem: z.number().min(-100).max(100_000).optional(),
    ncm: digitos(8, "O NCM tem 8 dígitos.").optional(),
    cest: digitos(7, "O CEST tem 7 dígitos.").optional(),
    origem: z.number().int().min(0).max(8).optional(),
    cfop: digitos(4, "O CFOP tem 4 dígitos.").optional(),
    cstIcms: cst.optional(),
    icms: aliquota.optional(),
    cstPis: cst.optional(),
    pis: aliquota.optional(),
    cstCofins: cst.optional(),
    cofins: aliquota.optional(),
    cstIpi: cst.optional(),
    ipi: aliquota.optional(),
  })
  .strict();

export const transferenciaSchema = z
  .object({
    produtoId: z.string().uuid(),
    obraId: z.string().uuid(),
    sentido: z.enum(["para_projeto", "devolucao"]).optional(),
    quantidade: z.number().positive("Informe uma quantidade maior que zero.").max(1_000_000_000),
    observacao: z.string().trim().max(500).optional(),
  })
  .strict();

export const movimentoEstoqueSchema = z
  .object({
    produtoId: z.string().uuid(),
    obraId: z.string().uuid(),
    tipo: z.enum(["entrada", "saida", "ajuste"]),
    // Para "ajuste" isto é o saldo final desejado (não a diferença) — RF-04.
    quantidade: z.number().nonnegative(),
    // Só para "ajuste": o saldo que a UI mostrou quando o usuário preencheu o
    // formulário — usado como precondição otimista contra uma entrada/saída
    // concorrente entre a UI carregar e o envio (ver ajustarSaldo/definirSaldo
    // em estoqueActions.ts).
    saldoEsperado: z.number().nonnegative().optional(),
    valorUnitario: z.number().nonnegative().optional(),
    observacao: z.string().trim().max(500).optional(),
  })
  .strict()
  .superRefine((dados, ctx) => {
    if (dados.tipo === "ajuste" && dados.saldoEsperado === undefined) {
      ctx.addIssue({ code: "custom", path: ["saldoEsperado"], message: "Informe o saldo esperado." });
    }
    if (dados.tipo !== "ajuste" && dados.quantidade <= 0) {
      ctx.addIssue({ code: "custom", path: ["quantidade"], message: "Informe uma quantidade maior que zero." });
    }
  });
