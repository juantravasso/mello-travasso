import { randomBytes } from "node:crypto";
import assert from "node:assert/strict";
import { PrismaClient } from "@prisma/client";
import { efetivarCompra, salvarCompra, sugerirIdentificacao } from "../src/services/data/server/comprasCore.server";
import { garantirDeposito } from "../src/services/data/server/depositoCore.server";

// Compra por XML: identificação por código de barras, memória do fornecedor com conversão de unidade, aprendizado do
// código de barras, nota repetida e entrada no estoque já convertida. Banco DEMO, descartável; apaga só o que criou.
const prisma = new PrismaClient();
const marca = `cx-${randomBytes(3).toString("hex")}`;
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

const CHAVE = "33261112345678000199550010000141451000141451";

async function main() {
  const e = await prisma.empresa.create({ data: { documento: marca, razaoSocial: marca, tipoPessoa: "pj", plano: "ativo", aceiteTermosVersao: "t", aceiteTermosEm: iso(), primeiraPublicacaoEm: iso(), criadoEm: iso(), atualizadoEm: iso() } });
  const ctx = { empresaId: e.id, nome: "Teste" };
  const deposito = { id: await garantirDeposito(e.id) };
  const forn = await prisma.fornecedor.create({ data: { empresaId: e.id, nome: "FOUR DISTRIBUIDORA", documento: "12345678000199", criadoEm: iso(), atualizadoEm: iso() } });
  const piso = await prisma.produto.create({ data: { empresaId: e.id, nome: "Piso Bleu 84x84", unidade: "m2", codigoBarras: "7891234567895", criadoEm: iso(), atualizadoEm: iso() } });
  const agua = await prisma.produto.create({ data: { empresaId: e.id, nome: "Agua mineral 500ml", unidade: "un", criadoEm: iso(), atualizadoEm: iso() } });

  const base = (extra: Record<string, unknown> = {}, itens?: unknown[]) => ({
    origem: "xml",
    fornecedorId: forn.id,
    fornecedorNome: forn.nome,
    numeroNf: "14145",
    serie: "1",
    chaveAcesso: CHAVE,
    dataEmissao: "2026-11-30",
    dataCompra: "2026-11-30",
    obraId: deposito.id,
    frete: 0,
    seguro: 0,
    outrasDespesas: 0,
    comprovanteUrl: "",
    itens: itens ?? [
      { descricao: "PISO CERAL POLIDADO BLEU 84 X 84", codigoFornecedor: "112790095", codigoBarras: "7891234567895", unidade: "MT", quantidade: 10, valorUnitario: 29.09, desconto: 0, valorTotal: 290.9, obraId: deposito.id, fatorConversao: 1 },
      { descricao: "AGUA CX C/12", codigoFornecedor: "AG12", unidade: "CX", quantidade: 2, valorUnitario: 24, desconto: 0, valorTotal: 48, obraId: deposito.id, fatorConversao: 12 },
    ],
    ...extra,
  });

  await teste("1. sem vínculo anterior: o mesmo código de barras identifica o produto sozinho; o outro item fica sem sugestão", async () => {
    const r = await sugerirIdentificacao(ctx, { fornecedorId: forn.id, itens: [{ descricao: "PISO CERAL POLIDADO BLEU 84 X 84", codigoFornecedor: "112790095", codigoBarras: "7891234567895" }, { descricao: "AGUA CX C/12", codigoFornecedor: "AG12" }] });
    assert.equal(r[0]?.produtoId, piso.id);
    assert.equal(r[0]?.motivo, "codigo_barras");
    assert.equal(r[1], null);
  });

  let compraId = "";
  await teste("2. salva o rascunho com código de barras e conversão; mesma nota (chave) não entra de novo", async () => {
    const itens = base().itens as Record<string, unknown>[];
    itens[0].produtoId = piso.id;
    itens[1].produtoId = agua.id;
    const r = await salvarCompra(ctx, base({}, itens));
    compraId = r.id;
    const gravado = await prisma.compraItem.findMany({ where: { compraId }, orderBy: { ordem: "asc" } });
    assert.equal(gravado[0].codigoBarras, "7891234567895");
    assert.equal(gravado[1].fatorConversao, 12);
    await assert.rejects(() => salvarCompra(ctx, base({}, itens)), /já foi lançada na compra/);
    await salvarCompra(ctx, base({}, itens), compraId); // editar a própria compra continua valendo
  });

  await teste("3. efetivar entra no estoque já convertido: 2 caixas × 12 = 24 unidades, custo por unidade", async () => {
    await efetivarCompra(ctx, compraId);
    const saldoAgua = await prisma.saldoEstoque.findFirst({ where: { empresaId: e.id, produtoId: agua.id } });
    assert.equal(saldoAgua?.quantidade, 24);
    const produto = await prisma.produto.findUniqueOrThrow({ where: { id: agua.id } });
    assert.equal(produto.custoMedio, 2, "R$ 48 / 24 unidades");
    const saldoPiso = await prisma.saldoEstoque.findFirst({ where: { empresaId: e.id, produtoId: piso.id } });
    assert.equal(saldoPiso?.quantidade, 10);
  });

  await teste("4. a conversão fica lembrada por fornecedor e o código de barras é aprendido pelo produto", async () => {
    const v = await prisma.vinculoProduto.findFirst({ where: { empresaId: e.id, produtoId: agua.id } });
    assert.equal(v?.fatorConversao, 12);
    const r = await sugerirIdentificacao(ctx, { fornecedorId: forn.id, itens: [{ descricao: "AGUA CX C/12", codigoFornecedor: "AG12" }] });
    assert.equal(r[0]?.produtoId, agua.id);
    assert.equal(r[0]?.motivo, "vinculo");
    assert.equal(r[0]?.fatorConversao, 12);
    // Próxima nota traz o EAN da água: o produto aprende o código na hora de gravar o vínculo.
    const itens = [{ descricao: "AGUA CX C/12", codigoFornecedor: "AG12", codigoBarras: "7894900011517", unidade: "CX", quantidade: 1, valorUnitario: 24, desconto: 0, valorTotal: 24, obraId: deposito.id, fatorConversao: 12, produtoId: agua.id }];
    await salvarCompra(ctx, base({ chaveAcesso: "33261112345678000199550010000141461000141461", numeroNf: "14146" }, itens));
    assert.equal((await prisma.produto.findUniqueOrThrow({ where: { id: agua.id } })).codigoBarras, "7894900011517");
    const r2 = await sugerirIdentificacao(ctx, { fornecedorId: forn.id, itens: [{ descricao: "OUTRO NOME", codigoBarras: "7894900011517" }] });
    assert.equal(r2[0]?.produtoId, agua.id);
  });

  await teste("5. entradas inválidas são recusadas: código de barras com letras e conversão zero", async () => {
    const mau = (campos: Record<string, unknown>) => [{ descricao: "X", quantidade: 1, valorUnitario: 1, desconto: 0, valorTotal: 1, obraId: deposito.id, ...campos }];
    await assert.rejects(() => salvarCompra(ctx, base({ chaveAcesso: undefined }, mau({ codigoBarras: "abc" }))), /código de barras/);
    await assert.rejects(() => salvarCompra(ctx, base({ chaveAcesso: undefined }, mau({ fatorConversao: 0 }))), /conversão/);
  });
}

async function limpar() {
  const empresas = await prisma.empresa.findMany({ where: { razaoSocial: { startsWith: marca } }, select: { id: true } });
  const ids = empresas.map((x) => x.id);
  await prisma.$transaction([
    prisma.vinculoProduto.deleteMany({ where: { empresaId: { in: ids } } }),
    prisma.movimentoEstoque.deleteMany({ where: { empresaId: { in: ids } } }),
    prisma.saldoEstoque.deleteMany({ where: { empresaId: { in: ids } } }),
    prisma.itemProduto.deleteMany({ where: { produto: { empresaId: { in: ids } } } }),
    prisma.compraItem.deleteMany({ where: { compra: { empresaId: { in: ids } } } }),
    prisma.compra.deleteMany({ where: { empresaId: { in: ids } } }),
    prisma.rateioConta.deleteMany({ where: { contaFinanceira: { empresaId: { in: ids } } } }),
    prisma.contaFinanceira.deleteMany({ where: { empresaId: { in: ids } } }),
    prisma.produto.deleteMany({ where: { empresaId: { in: ids } } }),
    prisma.fornecedor.deleteMany({ where: { empresaId: { in: ids } } }),
    prisma.eventoProduto.deleteMany({ where: { empresaId: { in: ids } } }),
    prisma.obra.deleteMany({ where: { empresaId: { in: ids } } }),
    prisma.empresa.deleteMany({ where: { id: { in: ids } } }),
  ]);
}

main()
  .catch((err) => resultados.push({ nome: "execução", ok: false, erro: err instanceof Error ? (err.stack ?? err.message) : String(err) }))
  .finally(async () => {
    await limpar().catch((err) => console.error("FALHA NA LIMPEZA — conferir registros com o marcador", marca, String(err).slice(0, 300)));
    const sobraram = await prisma.empresa.count({ where: { razaoSocial: { startsWith: marca } } }).catch(() => -1);
    await prisma.$disconnect();
    for (const r of resultados) console.log(`${r.ok ? "ok    " : "FALHOU"} ${r.nome}${r.erro ? `\n         ${r.erro}` : ""}`);
    const falhas = resultados.filter((r) => !r.ok).length;
    console.log(`\n${resultados.length - falhas}/${resultados.length} cenários passaram. Empresas que sobraram: ${sobraram}.`);
    process.exit(falhas === 0 && sobraram === 0 ? 0 : 1);
  });
