import { randomBytes } from "node:crypto";
import assert from "node:assert/strict";
import { PrismaClient } from "@prisma/client";
import { efetivarCompra, salvarCompra } from "../src/services/data/server/comprasCore.server";
import { garantirDeposito } from "../src/services/data/server/depositoCore.server";
import { fluxoDeCaixa, painelFinanceiro, rentabilidadeDosProjetos, resultadoDoPeriodo } from "../src/services/data/server/financeiroCore.server";

// Financeiro: DRE com compra dividida entre depósito e projeto, juros e desconto, fluxo e rentabilidade. Banco DEMO,
// descartável; apaga só o que criou.
const prisma = new PrismaClient();
const marca = `fin-${randomBytes(3).toString("hex")}`;
const iso = () => new Date().toISOString();
const hoje = new Date().toLocaleDateString("sv-SE", { timeZone: "America/Sao_Paulo" });
const resultados: { nome: string; ok: boolean; erro?: string }[] = [];
async function teste(nome: string, corpo: () => Promise<void>) {
  try {
    await corpo();
    resultados.push({ nome, ok: true });
  } catch (e) {
    resultados.push({ nome, ok: false, erro: e instanceof Error ? (e.stack ?? e.message) : String(e) });
  }
}

async function empresa(sufixo: string) {
  return prisma.empresa.create({ data: { documento: `${marca}-${sufixo}`, razaoSocial: marca, tipoPessoa: "pj", plano: "ativo", aceiteTermosVersao: "t", aceiteTermosEm: iso(), primeiraPublicacaoEm: iso(), criadoEm: iso(), atualizadoEm: iso() } });
}

async function main() {
  const e = await empresa("a");
  const outra = await empresa("b");
  const deposito = await garantirDeposito(e.id);
  const obra = await prisma.obra.create({ data: { empresaId: e.id, nome: "Apto 302", cliente: "Ana", status: "em_andamento", dataInicio: hoje, criadoEm: iso(), atualizadoEm: iso() } });
  const cimento = await prisma.produto.create({ data: { empresaId: e.id, nome: "Cimento", unidade: "sc", criadoEm: iso(), atualizadoEm: iso() } });
  const conta = (dados: Record<string, unknown>) =>
    prisma.contaFinanceira.create({ data: { empresaId: e.id, dataLancamento: hoje, dataVencimento: hoje, status: "em_aberto", favorecidoOuCliente: "x", descricao: "x", comprovanteUrl: "", criadoEm: iso(), atualizadoEm: iso(), ...dados } as never });

  // Receita de R$ 1.000 no projeto, recebida com R$ 20 de juros; aluguel de R$ 300 pago com R$ 10 de desconto.
  await conta({ tipo: "receber", obraId: obra.id, valorCentavos: 102_000, jurosCentavos: 2_000, categoria: "servicos", status: "baixada", dataBaixa: hoje });
  await conta({ tipo: "pagar", valorCentavos: 29_000, descontoCentavos: 1_000, categoria: "aluguel", status: "baixada", dataBaixa: hoje });
  await conta({ tipo: "pagar", valorCentavos: 5_000, categoria: "aluguel", status: "cancelada" });
  // Compra de 10 sacos a R$ 30: 4 vão para o projeto, 6 ficam no depósito. Em aberto.
  const compra = await salvarCompra({ empresaId: e.id, nome: "t" }, {
    origem: "manual", fornecedorNome: "Forn", dataCompra: hoje, obraId: deposito, frete: 0, seguro: 0, outrasDespesas: 0, comprovanteUrl: "",
    itens: [{ descricao: "Cimento", produtoId: cimento.id, unidade: "sc", quantidade: 10, valorUnitario: 30, desconto: 0, valorTotal: 300, obraId: deposito, fatorConversao: 1, destinos: [{ obraId: obra.id, quantidade: 4 }] }],
  });
  await efetivarCompra({ empresaId: e.id, nome: "t" }, compra.id);

  await teste("1. DRE por competência: só o material do projeto é custo; juros e desconto no financeiro; cancelada fora", async () => {
    const r = await resultadoDoPeriodo(e.id, hoje, hoje, "competencia");
    const linhas = Object.fromEntries(r.dre.linhas.map((l) => [l.chave, l.centavos]));
    assert.equal(linhas.receita_servicos, 100_000);
    assert.equal(linhas.csp, -12_000);
    assert.equal(linhas.desp_infraestrutura, -30_000);
    assert.equal(linhas.juros_recebidos, 2_000);
    assert.equal(linhas.descontos_obtidos, 1_000);
    assert.equal(r.dre.lucro, 61_000);
    assert.equal(r.dre.semClassificacao, 0);
  });

  await teste("2. por caixa a compra em aberto fica de fora", async () => {
    const r = await resultadoDoPeriodo(e.id, hoje, hoje, "caixa");
    assert.equal(r.dre.lucro, 73_000);
  });

  await teste("3. fluxo e painel: o que entrou, o que saiu e o que ainda vence", async () => {
    const f = await fluxoDeCaixa(e.id, hoje, hoje, "dia", hoje);
    assert.deepEqual(f.periodos.map((p) => [p.entrou, p.saiu, p.aPagar, p.saldo]), [[102_000, 29_000, 30_000, -30_000]]);
    const p = await painelFinanceiro(e.id, hoje);
    assert.equal(p.aPagar, 300);
    assert.equal(p.menorSaldo.valor, -300);
    assert.equal(p.temConta, false);
    assert.equal(p.meses.at(-1)?.lucro, 610);
  });

  await teste("4. rentabilidade do projeto: receita menos a parte dele na compra", async () => {
    const [p] = await rentabilidadeDosProjetos(e.id);
    assert.deepEqual([p?.nome, p?.receita, p?.custo, p?.margem], ["Apto 302", 1020, 120, 900]);
  });

  await teste("5. outra empresa não vê nada", async () => {
    assert.equal((await resultadoDoPeriodo(outra.id, hoje, hoje, "competencia")).lancamentos.length, 0);
    assert.equal((await rentabilidadeDosProjetos(outra.id)).length, 0);
    assert.equal((await fluxoDeCaixa(outra.id, hoje, hoje, "dia", hoje)).periodos.length, 0);
  });
}

async function limpar() {
  const ids = (await prisma.empresa.findMany({ where: { documento: { startsWith: marca } }, select: { id: true } })).map((e) => e.id);
  const where = { empresaId: { in: ids } };
  await prisma.$transaction([
    prisma.movimentoEstoque.deleteMany({ where }),
    prisma.saldoEstoque.deleteMany({ where }),
    prisma.vinculoProduto.deleteMany({ where }),
    prisma.itemProduto.deleteMany({ where }),
    prisma.compraItem.deleteMany({ where: { compra: where } }),
    prisma.compra.deleteMany({ where }),
    prisma.rateioConta.deleteMany({ where: { contaFinanceira: where } }),
    prisma.contaFinanceira.deleteMany({ where }),
    prisma.produto.deleteMany({ where }),
    prisma.obra.deleteMany({ where }),
    prisma.eventoProduto.deleteMany({ where }),
    prisma.empresa.deleteMany({ where: { id: { in: ids } } }),
  ]);
}

main()
  .catch((e) => resultados.push({ nome: "preparação", ok: false, erro: e instanceof Error ? (e.stack ?? e.message) : String(e) }))
  .finally(async () => {
    await limpar().catch((e) => {
      console.error("limpeza falhou:", e);
      resultados.push({ nome: "limpeza", ok: false });
    });
    await prisma.$disconnect();
    for (const r of resultados) console.log(`${r.ok ? "ok  " : "FALHA"} ${r.nome}${r.erro ? `\n${r.erro}` : ""}`);
    console.log(`\n${resultados.filter((r) => r.ok).length}/${resultados.length} passaram`);
    process.exit(resultados.every((r) => r.ok) ? 0 : 1);
  });
