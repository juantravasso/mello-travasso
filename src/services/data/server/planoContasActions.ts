"use server";

import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { exigirGestaoAction, exigirGestaoEscritaAction } from "@/lib/auth/dal";
import { ACESSO } from "@/lib/auth/modulos";
import { LINHAS_DRE } from "@/lib/erp/dre";
import { proximoCodigo } from "@/lib/erp/planoDeContas";
import type { ContaPlano, ResultadoAction, SalvarContaPlanoInput, TipoConta } from "@/types";
import { planoDaEmpresa } from "./planoContas.server";
import { ErroDeNegocio, executar } from "./resultado.server";

const tipoSchema = z.enum(["pagar", "receber"]);
const salvarSchema = z
  .object({
    chave: z.string().trim().min(1).max(100).optional(),
    tipo: tipoSchema,
    codigo: z.string().trim().max(12).optional(),
    nome: z.string().trim().min(1, "Informe o nome da conta.").max(80),
    grupo: z.string().trim().max(60).optional(),
    linhaDre: z.enum(["", ...LINHAS_DRE.map((l) => l.chave)]).optional(),
    ativo: z.boolean().optional(),
  })
  .strict();

export async function listarPlanoDeContas(tipo: TipoConta): Promise<ContaPlano[]> {
  const sessao = await exigirGestaoAction(...ACESSO.catalogoLer);
  return planoDaEmpresa(sessao.empresaId, tipoSchema.parse(tipo));
}

/** Cria ou altera uma conta do plano. Só o dono: muda as listas e o resultado de toda a empresa. */
export async function salvarContaDoPlano(entrada: SalvarContaPlanoInput): Promise<ResultadoAction<null>> {
  return executar(async () => {
    const sessao = await exigirGestaoEscritaAction(...ACESSO.catalogoEscrever);
    if (sessao.papel !== "dono") throw new ErroDeNegocio("Só o dono da empresa muda o plano de contas.");
    const parsed = salvarSchema.safeParse(entrada);
    if (!parsed.success) throw new ErroDeNegocio(parsed.error.issues[0]?.message ?? "Dados inválidos.");
    const d = parsed.data;
    const empresaId = sessao.empresaId;
    const plano = await planoDaEmpresa(empresaId, d.tipo);
    const atual = d.chave ? plano.find((c) => c.chave === d.chave) : undefined;
    if (d.chave && !atual) throw new ErroDeNegocio("Conta não encontrada.");
    if (plano.some((c) => c.chave !== d.chave && c.nome.toLowerCase() === d.nome.toLowerCase())) throw new ErroDeNegocio("Já existe uma conta com esse nome.");
    const codigo = d.codigo || atual?.codigo || proximoCodigo(d.tipo, plano.map((c) => c.codigo));
    const dono = plano.find((c) => c.chave !== d.chave && c.codigo === codigo);
    if (dono) throw new ErroDeNegocio(`O código ${codigo} já é da conta "${dono.nome}".`);

    const atualizadoEm = new Date().toISOString();
    await prisma.$transaction(async (tx) => {
      let chave = d.chave;
      if (!chave) chave = (await tx.categoriaPersonalizada.create({ data: { empresaId, tipoConta: d.tipo, rotulo: d.nome, criadoEm: atualizadoEm } })).id;
      else if (!atual!.padrao) await tx.categoriaPersonalizada.updateMany({ where: { id: chave, empresaId }, data: { rotulo: d.nome } });
      const campos = { codigo, nome: d.nome, grupo: d.grupo ?? "", linhaDre: d.linhaDre ?? "", ativo: d.ativo ?? true, atualizadoEm };
      await tx.contaDoPlano.upsert({
        where: { empresaId_tipoConta_chave: { empresaId, tipoConta: d.tipo, chave } },
        create: { empresaId, tipoConta: d.tipo, chave, ...campos },
        update: campos,
      });
    });
    return null;
  });
}
