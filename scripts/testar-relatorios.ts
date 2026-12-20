import { randomBytes } from "node:crypto";
import assert from "node:assert/strict";
import { PrismaClient } from "@prisma/client";
import { RELATORIOS, type DefinicaoRelatorio } from "../src/lib/erp/relatorios";
import { desempenhoDoUsuario, gerarRelatorio } from "../src/services/data/server/relatoriosCore.server";

// Relatórios em tabela e desempenho por usuário: números, período e isolamento entre empresas. Banco DEMO, descartável; apaga só o que criou.
const prisma = new PrismaClient();
const marca = `rel-${randomBytes(3).toString("hex")}`;
const iso = () => new Date().toISOString();
const resultados: { nome: string; ok: boolean; erro?: string }[] = [];
async function teste(nome: string, corpo: () => Promise<void>) {
  try {
    await corpo();
    resultados.push({ nome, ok: true });
  } catch (e) {
    resultados.push({ nome, ok: false, erro: e instanceof Error ? (e.stack ?? e.message) : String(e) });
  }
}

async function main() {
  const base = { razaoSocial: marca, tipoPessoa: "pj" as const, plano: "ativo" as const, aceiteTermosVersao: "t", aceiteTermosEm: iso(), criadoEm: iso(), atualizadoEm: iso() };
  const { id: empresaId } = await prisma.empresa.create({ data: { ...base, documento: `${marca}-a` } });
  const { id: outra } = await prisma.empresa.create({ data: { ...base, documento: `${marca}-b` } });
  const usuario = await prisma.usuario.create({ data: { empresaId, nome: "Rita", usuarioLogin: "rita", senhaHash: "x", papel: "dono", criadoEm: iso(), atualizadoEm: iso() } });
  const cliente = await prisma.cliente.create({ data: { empresaId, codigo: 1, dataCadastro: "2026-12-01", tipoPessoa: "PF", documento: "12345678901", razaoSocial: "Ana Lima", criadoEm: iso(), atualizadoEm: iso() } });
  const orcamento = (numero: number, status: string, total: number, extra: object = {}) =>
    prisma.orcamento.create({ data: { empresaId, numero, status, clienteId: cliente.id, data: "2026-12-05", validadeAte: "2026-12-30", titulo: `Serviço ${numero}`, totalCentavos: total, criadoPorNome: "Rita", criadoEm: iso(), atualizadoEm: iso(), ...extra } });
  await orcamento(1, "aprovado", 100000, { criadoPorId: usuario.id, respondidoEm: "2026-12-10T12:00:00.000Z" });
  // Antigo (sem identificador) entra pelo nome; aprovado às 22h do dia 30/11 no Brasil fica fora de dezembro.
  await orcamento(2, "aprovado", 50000, { respondidoEm: "2026-12-01T12:00:00.000Z" });
  await orcamento(3, "aprovado", 70000, { respondidoEm: "2026-12-01T01:00:00.000Z" });
  await orcamento(4, "enviado", 30000);
  await orcamento(5, "aprovado", 99900, { criadoPorId: "outra-pessoa", respondidoEm: "2026-12-10T12:00:00.000Z" });

  await teste("1. desempenho conta por pessoa, pela data da resposta no Brasil", async () => {
    const d = await desempenhoDoUsuario(empresaId, usuario.id, "2026-12-01", "2026-12-20");
    assert.deepEqual([d.aprovados, d.valorAprovado, d.emAberto, d.valorEmAberto, d.recusados], [2, 1500, 1, 300, 0]);
    await assert.rejects(desempenhoDoUsuario(outra, usuario.id, "2026-12-01", "2026-12-20"), /não encontrado/);
    await assert.rejects(desempenhoDoUsuario(empresaId, usuario.id, "2026-12-20", "2026-12-01"), /período/);
  });

  await teste("2. contas, fornecedores e produtos somam certo e respeitam o período", async () => {
    const forn = await prisma.fornecedor.create({ data: { empresaId, nome: "Depósito Sul", criadoEm: iso(), atualizadoEm: iso() } });
    const conta = (venc: string, centavos: number, status: "em_aberto" | "cancelada" = "em_aberto") =>
      prisma.contaFinanceira.create({ data: { empresaId, tipo: "pagar", valorCentavos: centavos, dataLancamento: venc, dataVencimento: venc, status, descricao: "Material", favorecidoOuCliente: "Depósito Sul", fornecedorId: forn.id, comprovanteUrl: "", criadoEm: iso(), atualizadoEm: iso() } });
    await conta("2026-12-05", 10000);
    await conta("2026-12-25", 5000);
    await conta("2026-12-06", 99999, "cancelada");
    await conta("2027-01-05", 7000);
    const r = await gerarRelatorio(empresaId, "contas-a-pagar", "2026-12-01", "2026-12-31", "2026-12-20");
    assert.equal(r.linhas.length, 2);
    assert.match(r.resumo.replace(/\s/g, " "), /total R\$ 150,00 · em aberto R\$ 150,00 · vencido R\$ 100,00/);
    await prisma.produto.create({ data: { empresaId, nome: "Cimento", custoMedio: 30, precoVendaCentavos: 4000, estoqueMinimo: 5, criadoEm: iso(), atualizadoEm: iso() } });
    const p = await gerarRelatorio(empresaId, "produtos", "", "", "2026-12-20");
    assert.equal(p.linhas[0].celulas[5], "25,0%");
    assert.match(p.resumo, /1 abaixo do mínimo/);
  });

  await teste("3. todo relatório gerado do catálogo funciona e não traz dado de outra empresa", async () => {
    for (const def of (RELATORIOS as readonly DefinicaoRelatorio[]).filter((d) => !d.href)) {
      const r = await gerarRelatorio(outra, def.chave, "2026-12-01", "2026-12-31", "2026-12-20");
      assert.equal(r.linhas.length, 0, def.chave);
      const cheia = await gerarRelatorio(empresaId, def.chave, "2026-12-01", "2026-12-31", "2026-12-20");
      for (const l of cheia.linhas) assert.equal(l.celulas.length, cheia.colunas.length, def.chave);
    }
  });
}

main()
  .catch((e) => resultados.push({ nome: "preparação", ok: false, erro: e instanceof Error ? (e.stack ?? e.message) : String(e) }))
  .finally(async () => {
    try {
      const ids = (await prisma.empresa.findMany({ where: { razaoSocial: marca }, select: { id: true } })).map((e) => e.id);
      const daEmpresa = { empresaId: { in: ids } };
      await prisma.orcamento.deleteMany({ where: daEmpresa });
      await prisma.contaFinanceira.deleteMany({ where: daEmpresa });
      await prisma.fornecedor.deleteMany({ where: daEmpresa });
      await prisma.produto.deleteMany({ where: daEmpresa });
      await prisma.cliente.deleteMany({ where: daEmpresa });
      await prisma.usuario.deleteMany({ where: daEmpresa });
      await prisma.empresa.deleteMany({ where: { id: { in: ids } } });
    } catch (e) {
      console.error("limpeza falhou:", e);
      resultados.push({ nome: "limpeza", ok: false });
    }
    await prisma.$disconnect();
    for (const r of resultados) console.log(`${r.ok ? "ok  " : "FALHA"} ${r.nome}${r.erro ? `\n${r.erro}` : ""}`);
    console.log(`\n${resultados.filter((r) => r.ok).length}/${resultados.length} passaram`);
    process.exit(resultados.every((r) => r.ok) ? 0 : 1);
  });
