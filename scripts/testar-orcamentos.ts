import { randomBytes } from "node:crypto";
import assert from "node:assert/strict";
import { PrismaClient } from "@prisma/client";
import { aprovarOrcamento, listarOrcamentos, obterOrcamento, opcoesDoOrcamento, responderOrcamento, salvarOrcamento } from "../src/services/data/server/orcamentosCore.server";

// Orçamento de serviço: numeração, totais no servidor, catálogo que se forma, aprovação (projeto + parcelas) e
// isolamento entre empresas. Banco DEMO, descartável; apaga só o que criou.
const prisma = new PrismaClient();
const marca = `orc-${randomBytes(3).toString("hex")}`;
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

async function empresa(sufixo: string) {
  const e = await prisma.empresa.create({ data: { documento: `${marca}-${sufixo}`, razaoSocial: marca, tipoPessoa: "pj", plano: "ativo", aceiteTermosVersao: "t", aceiteTermosEm: iso(), primeiraPublicacaoEm: iso(), criadoEm: iso(), atualizadoEm: iso() } });
  return { empresaId: e.id, nome: "Teste" };
}

async function main() {
  const ctx = await empresa("a");
  const outra = await empresa("b");
  const cliente = await prisma.cliente.create({ data: { empresaId: ctx.empresaId, codigo: 1, dataCadastro: "2026-12-01", tipoPessoa: "PF", documento: "12345678901", razaoSocial: "Ana Lima", telefone: "21988887777", criadoEm: iso(), atualizadoEm: iso() } });
  const tinta = await prisma.produto.create({ data: { empresaId: ctx.empresaId, nome: "Tinta acrílica 18L", unidade: "un", precoVendaCentavos: 30000, criadoEm: iso(), atualizadoEm: iso() } });

  const base = (extra: Record<string, unknown> = {}) => ({
    clienteId: cliente.id,
    data: "2026-12-19",
    validadeAte: "2027-01-03",
    titulo: "Pintura do apartamento 302",
    itens: [
      { tipo: "servico", descricao: "Pintura de paredes", unidade: "m2", quantidade: 100, valorUnitario: 25 },
      { tipo: "material", produtoId: tinta.id, descricao: "Tinta acrílica 18L", unidade: "un", quantidade: 2, valorUnitario: 300 },
    ],
    desconto: 100,
    ...extra,
  });

  let id = "";
  await teste("1. salva com total calculado no servidor e numeração sequencial; o serviço entra no catálogo", async () => {
    id = (await salvarOrcamento(ctx, base())).id;
    const o = await obterOrcamento(ctx, id);
    assert.equal(o.numero, 1);
    assert.equal(o.total, 3000);
    const segundo = await salvarOrcamento(ctx, base({ titulo: "Outro serviço" }));
    assert.equal((await obterOrcamento(ctx, segundo.id)).numero, 2);
    const opcoes = await opcoesDoOrcamento(ctx);
    assert.deepEqual(opcoes.servicos, [{ nome: "Pintura de paredes", unidade: "m2", preco: 25 }]);
  });

  await teste("2. recusa dados ruins: desconto maior que tudo, validade no passado da data, edição com versão velha", async () => {
    await assert.rejects(() => salvarOrcamento(ctx, base({ desconto: 9999 })), /maior que zero/);
    await assert.rejects(() => salvarOrcamento(ctx, base({ validadeAte: "2026-12-01" })), /validade/);
    await assert.rejects(() => salvarOrcamento(ctx, base(), id, "2000-01-01T00:00:00.000Z"), /mudou/);
  });

  await teste("3. outra empresa não vê, não edita, não aprova e não usa o cliente", async () => {
    assert.equal((await listarOrcamentos(outra)).length, 0);
    await assert.rejects(() => obterOrcamento(outra, id), /não encontrado/);
    await assert.rejects(() => responderOrcamento(outra, id, "cancelado"), /não encontrado/);
    await assert.rejects(() => aprovarOrcamento(outra, id, { projeto: { nome: "Invasão" }, parcelas: [{ valor: 3000, dataVencimento: "2027-01-10" }] }), /não encontrado/);
    await assert.rejects(() => salvarOrcamento(outra, base()), /Cliente não encontrado/);
  });

  await teste("4. aprovar: cria o projeto com o previsto e lança as parcelas; soma errada é recusada; não aprova duas vezes", async () => {
    await assert.rejects(() => aprovarOrcamento(ctx, id, { projeto: { nome: "Apto 302" }, parcelas: [{ valor: 100, dataVencimento: "2027-01-10" }] }), /soma das parcelas/);
    const entrada = { projeto: { nome: "Apto 302" }, parcelas: [{ valor: 1500, dataVencimento: "2027-01-10" }, { valor: 1500, dataVencimento: "2027-02-10" }] };
    const tentativas = await Promise.allSettled([aprovarOrcamento(ctx, id, entrada), aprovarOrcamento(ctx, id, entrada)]);
    assert.equal(tentativas.filter((t) => t.status === "fulfilled").length, 1);
    const o = await obterOrcamento(ctx, id);
    assert.equal(o.status, "aprovado");
    assert.equal(o.projetoNome, "Apto 302");
    const obra = await prisma.obra.findUniqueOrThrow({ where: { id: o.obraId! } });
    assert.equal(Number(obra.orcamentoPrevistoCentavos), 300000);
    const contas = await prisma.contaFinanceira.findMany({ where: { empresaId: ctx.empresaId }, orderBy: { dataVencimento: "asc" } });
    assert.deepEqual(contas.map((c) => [c.tipo, Number(c.valorCentavos), c.parcelaNumero, c.obraId === obra.id]), [["receber", 150000, 1, true], ["receber", 150000, 2, true]]);
    await assert.rejects(() => salvarOrcamento(ctx, base(), id, o.versao), /já foi respondido/);
  });

  await teste("5. aditivo no mesmo projeto soma ao previsto; recusar e reabrir; cancelado não aprova", async () => {
    const o1 = await obterOrcamento(ctx, id);
    const novo = (await salvarOrcamento(ctx, base({ titulo: "Aditivo" }))).id;
    await aprovarOrcamento(ctx, novo, { projeto: { obraId: o1.obraId! }, parcelas: [{ valor: 3000, dataVencimento: "2027-03-10" }] });
    const obra = await prisma.obra.findUniqueOrThrow({ where: { id: o1.obraId! } });
    assert.equal(Number(obra.orcamentoPrevistoCentavos), 600000);

    const outroId = (await salvarOrcamento(ctx, base())).id;
    assert.equal((await responderOrcamento(ctx, outroId, "recusado", "achou caro")).motivoRecusa, "achou caro");
    assert.equal((await responderOrcamento(ctx, outroId, "rascunho")).status, "rascunho");
    await responderOrcamento(ctx, outroId, "cancelado");
    await assert.rejects(() => aprovarOrcamento(ctx, outroId, { projeto: { nome: "Xis" }, parcelas: [{ valor: 3000, dataVencimento: "2027-01-10" }] }), /já foi respondido/);
    await assert.rejects(() => responderOrcamento(ctx, outroId, "enviado"), /situação atual/);
  });
}

async function limpar() {
  const ids = (await prisma.empresa.findMany({ where: { documento: { startsWith: marca } }, select: { id: true } })).map((e) => e.id);
  const where = { empresaId: { in: ids } };
  await prisma.$transaction([
    prisma.orcamento.deleteMany({ where }),
    prisma.servicoCatalogo.deleteMany({ where }),
    prisma.contaFinanceira.deleteMany({ where }),
    prisma.obra.deleteMany({ where }),
    prisma.produto.deleteMany({ where }),
    prisma.cliente.deleteMany({ where }),
    prisma.empresa.deleteMany({ where: { id: { in: ids } } }),
  ]);
}

main()
  .catch((e) => resultados.push({ nome: "preparação", ok: false, erro: e instanceof Error ? (e.stack ?? e.message) : String(e) }))
  .finally(async () => {
    await limpar().catch((e) => console.error("limpeza falhou:", e));
    await prisma.$disconnect();
    for (const r of resultados) console.log(`${r.ok ? "ok  " : "FALHA"} ${r.nome}${r.erro ? `\n${r.erro}` : ""}`);
    console.log(`\n${resultados.filter((r) => r.ok).length}/${resultados.length} passaram`);
    process.exit(resultados.every((r) => r.ok) ? 0 : 1);
  });
