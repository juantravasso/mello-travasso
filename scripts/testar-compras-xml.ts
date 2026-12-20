import { randomBytes } from "node:crypto";
import assert from "node:assert/strict";
import { PrismaClient } from "@prisma/client";
import { cancelarCompra, efetivarCompra, obterCompra, salvarCompra, sugerirIdentificacao } from "../src/services/data/server/comprasCore.server";
import { cancelarDevolucao, criarDevolucao, efetivarDevolucao, obterDevolucao, registrarNfeDevolucao, salvarDevolucao } from "../src/services/data/server/devolucaoCore.server";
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

  const projeto = await prisma.obra.create({ data: { empresaId: e.id, nome: "Casa A", cliente: "C", status: "em_andamento", dataInicio: "2026-11-01", criadoEm: iso(), atualizadoEm: iso() } });
  const cimento = await prisma.produto.create({ data: { empresaId: e.id, nome: "Cimento", unidade: "un", criadoEm: iso(), atualizadoEm: iso() } });
  const item = (extra: Record<string, unknown> = {}) => [{ descricao: "CIMENTO", unidade: "SC", quantidade: 10, valorUnitario: 30, desconto: 0, valorTotal: 300, obraId: deposito.id, produtoId: cimento.id, ...extra }];
  const semChave = { chaveAcesso: undefined, origem: "manual", numeroNf: "900", frete: 30, parcelas: [{ valor: 165, dataVencimento: "2027-01-10" }, { valor: 165, dataVencimento: "2027-02-10" }] };
  let dividida = "";

  await teste("6. separar parte para o projeto, com o frete no custo: 4 vão ao projeto e 6 ficam no estoque", async () => {
    await assert.rejects(() => salvarCompra(ctx, base(semChave, item({ destinos: [{ obraId: projeto.id, quantidade: 11 }] }))), /separado mais/);
    dividida = (await salvarCompra(ctx, base(semChave, item({ destinos: [{ obraId: projeto.id, quantidade: 4 }] })))).id;
    assert.deepEqual((await obterCompra(ctx, dividida))?.itens[0]?.destinos, [{ obraId: projeto.id, quantidade: 4 }]);
    await efetivarCompra(ctx, dividida);
    const saldos = await prisma.saldoEstoque.findMany({ where: { empresaId: e.id, produtoId: cimento.id } });
    assert.deepEqual(saldos.map((s) => [s.obraId, s.quantidade]), [[deposito.id, 6]]);
    assert.equal((await prisma.produto.findUniqueOrThrow({ where: { id: cimento.id } })).custoMedio, 33, "R$ 330 com frete / 10");
    const rateios = await prisma.rateioConta.findMany({ where: { obraId: projeto.id } });
    assert.equal(rateios.reduce((s, r) => s + Number(r.valorCentavos), 0), 13200, "4 de 10 sobre R$ 330, nas duas parcelas");
  });

  let devolucao = "";
  await teste("7. devolução: não passa do comprado nem do saldo, e abate a última parcela primeiro", async () => {
    devolucao = (await criarDevolucao(ctx, dividida)).id;
    assert.equal((await criarDevolucao(ctx, dividida)).id, devolucao, "reaproveita o rascunho");
    const inicial = await obterDevolucao(ctx, devolucao);
    const linha = inicial.devolviveis[0]!;
    assert.equal(linha.disponivel, 10);
    assert.equal(linha.valorUnitario, 30);
    const entrada = (quantidade: number) => ({ depositoId: deposito.id, motivo: "quebrado", itens: [{ compraItemId: linha.compraItemId, quantidade, valorUnitario: 30 }] });
    await assert.rejects(() => salvarDevolucao(ctx, devolucao, entrada(11)), /Só restam/);
    await salvarDevolucao(ctx, devolucao, entrada(8));
    await assert.rejects(() => efetivarDevolucao(ctx, { id: devolucao, financeiro: "abater", vencimento: "2027-01-05" }), /Falta saldo/);
    assert.equal((await obterDevolucao(ctx, devolucao)).status, "rascunho", "nada muda quando falha");
    await salvarDevolucao(ctx, devolucao, entrada(6));
    const r = await efetivarDevolucao(ctx, { id: devolucao, financeiro: "abater", vencimento: "2027-01-05" });
    assert.equal(r.status, "efetivada");
    assert.equal(r.emAberto, 150, "330 - 180");
    const saldo = await prisma.saldoEstoque.findFirst({ where: { empresaId: e.id, produtoId: cimento.id } });
    assert.equal(saldo?.quantidade, 0);
    const conta = await prisma.compra.findUniqueOrThrow({ where: { id: dividida } });
    const principal = await prisma.contaFinanceira.findUniqueOrThrow({ where: { id: conta.contaFinanceiraId! } });
    const contas = await prisma.contaFinanceira.findMany({ where: { parcelamentoId: principal.parcelamentoId! }, orderBy: { dataVencimento: "asc" }, include: { rateios: true } });
    assert.deepEqual(contas.map((c) => [c.status, Number(c.valorCentavos)]), [["em_aberto", 15000], ["cancelada", 16500]]);
    assert.equal(contas[0]!.rateios.reduce((s, x) => s + Number(x.valorCentavos), 0), 15000);
    assert.equal(Number(contas[0]!.rateios.find((x) => x.obraId === projeto.id)?.valorCentavos), 6600, "o projeto não perde a parte dele");
    await assert.rejects(() => efetivarDevolucao(ctx, { id: devolucao, financeiro: "abater", vencimento: "2027-01-05" }), /já foi efetivada/);
    await assert.rejects(() => cancelarCompra(ctx, { id: dividida, motivo: "teste" }), /devolução/);
  });

  await teste("8. 'o fornecedor devolve' cria a conta a receber; rascunho cancelado libera; outra empresa não enxerga", async () => {
    const outra = (await salvarCompra(ctx, base({ ...semChave, numeroNf: "901", parcelas: undefined }, item()))).id;
    await assert.rejects(() => criarDevolucao(ctx, outra), /efetivada/);
    await efetivarCompra(ctx, outra);
    const id = (await criarDevolucao(ctx, outra)).id;
    const d = await obterDevolucao(ctx, id);
    const entrada = { depositoId: deposito.id, motivo: "errado", itens: [{ compraItemId: d.devolviveis[0]!.compraItemId, quantidade: 2, valorUnitario: 30 }] };
    await salvarDevolucao(ctx, id, entrada);
    await cancelarDevolucao(ctx, id);
    const novo = (await criarDevolucao(ctx, outra)).id;
    assert.notEqual(novo, id);
    await salvarDevolucao(ctx, novo, entrada);
    await efetivarDevolucao(ctx, { id: novo, financeiro: "receber", vencimento: "2027-03-01" });
    const receber = await prisma.contaFinanceira.findFirstOrThrow({ where: { empresaId: e.id, tipo: "receber" } });
    assert.equal(Number(receber.valorCentavos), 6000);
    assert.equal(receber.dataVencimento, "2027-03-01");
    const estranho = { empresaId: "00000000-0000-4000-8000-000000000000", nome: "x" };
    await assert.rejects(() => obterDevolucao(estranho, novo), /não encontrada/);
    await assert.rejects(() => criarDevolucao(estranho, outra), /não encontrada/);
    await assert.rejects(() => salvarDevolucao(estranho, novo, entrada), /não encontrada/);
  });

  await teste("9. NF-e de devolução: só em devolução efetivada, emitida pela empresa e sem repetir", async () => {
    const [primeira, segunda] = await prisma.devolucaoCompra.findMany({ where: { empresaId: e.id, status: "efetivada" }, orderBy: { numero: "asc" }, select: { id: true } });
    const chave = (cnpj: string, numero: number) => {
      const base = `332612${cnpj}55001${String(numero).padStart(9, "0")}100000001`;
      let soma = 0;
      [...base].reverse().forEach((d, i) => (soma += Number(d) * ((i % 8) + 2)));
      return base + (soma % 11 < 2 ? 0 : 11 - (soma % 11));
    };
    const meu = String(Date.now()).padStart(14, "7").slice(-14);
    await prisma.empresa.update({ where: { id: e.id }, data: { documento: meu } });
    await assert.rejects(() => registrarNfeDevolucao(ctx, primeira!.id, chave("11222333000181", 5)), /CNPJ/);
    await assert.rejects(() => registrarNfeDevolucao(ctx, primeira!.id, "123"), /inválida/);
    const d = await registrarNfeDevolucao(ctx, primeira!.id, chave(meu, 77));
    assert.deepEqual([d.nfDevolucao?.numero, d.nfDevolucao?.serie], ["77", "1"]);
    await assert.rejects(() => registrarNfeDevolucao(ctx, segunda!.id, chave(meu, 77)), /outra devolução/);
    await assert.rejects(() => registrarNfeDevolucao({ empresaId: "00000000-0000-4000-8000-000000000000", nome: "x" }, primeira!.id, ""), /não encontrada/);
    assert.equal((await registrarNfeDevolucao(ctx, primeira!.id, "")).nfDevolucao, undefined);
  });
}

async function limpar() {
  const empresas = await prisma.empresa.findMany({ where: { razaoSocial: { startsWith: marca } }, select: { id: true } });
  const ids = empresas.map((x) => x.id);
  await prisma.$transaction([
    prisma.devolucaoCompra.deleteMany({ where: { empresaId: { in: ids } } }),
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
