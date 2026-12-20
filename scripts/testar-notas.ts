import { randomBytes, randomUUID } from "node:crypto";
import { createServer } from "node:http";
import assert from "node:assert/strict";
import { PrismaClient } from "@prisma/client";
import { atualizarNota, cancelarNota, emitirNota, listarNotas, opcoesDaNota, type Dependencias } from "../src/services/data/server/notaServicoCore.server";

// Nota de serviço contra um emissor SIMULADO (nada vai à Focus nem à prefeitura). Banco DEMO; apaga só o que criou.
const prisma = new PrismaClient();
const marca = `nf-${randomBytes(3).toString("hex")}`;
const iso = () => new Date().toISOString();
const dep: Dependencias = { agora: () => new Date(), ibgePorCep: async () => 3301702 };
const resultados: { nome: string; ok: boolean; erro?: string }[] = [];
async function teste(nome: string, corpo: () => Promise<void>) {
  try {
    await corpo();
    resultados.push({ nome, ok: true });
  } catch (e) {
    resultados.push({ nome, ok: false, erro: e instanceof Error ? (e.stack ?? e.message) : String(e) });
  }
}

const enviados: { metodo: string; url: string; corpo: Record<string, unknown> | null }[] = [];
let responder: (metodo: string) => [number, object] = () => [202, { status: "processando_autorizacao" }];
const emissor = createServer((req, res) => {
  let bruto = "";
  req.on("data", (d) => (bruto += d));
  req.on("end", () => {
    enviados.push({ metodo: req.method!, url: req.url!, corpo: bruto ? JSON.parse(bruto) : null });
    const [status, corpo] = responder(req.method!);
    res.writeHead(status, { "Content-Type": "application/json" });
    res.end(JSON.stringify(corpo));
  });
});

async function empresa(sufixo: string, documento: string) {
  return prisma.empresa.create({ data: { documento, razaoSocial: `${marca}-${sufixo}`, tipoPessoa: "pj", plano: "ativo", aceiteTermosVersao: "t", aceiteTermosEm: iso(), primeiraPublicacaoEm: iso(), criadoEm: iso(), atualizadoEm: iso(), inscricaoMunicipal: "123", regimeTributario: "1", cep: "25000000", logradouro: "Rua A", numero: "1", bairro: "Centro", cidade: "Duque de Caxias", estado: "RJ" } });
}

async function main() {
  await new Promise<void>((r) => emissor.listen(0, r));
  const porta = (emissor.address() as { port: number }).port;
  const e = await empresa("a", `${marca}-1`);
  const outra = await empresa("b", `${marca}-2`);
  // A liberação compara só dígitos; o documento de teste não é um CNPJ de verdade.
  const cnpj = `9${Date.now()}`.slice(0, 14);
  await prisma.empresa.update({ where: { id: e.id }, data: { documento: cnpj } });
  Object.assign(process.env, { FOCUS_NFE_TOKEN: "simulado", FOCUS_NFE_CNPJ: cnpj, FOCUS_NFE_URL: `http://127.0.0.1:${porta}`, FOCUS_NFE_AMBIENTE: "homologacao" });
  const cliente = await prisma.cliente.create({ data: { empresaId: e.id, codigo: 1, dataCadastro: "2026-01-01", tipoPessoa: "pf", documento: "12345678909", razaoSocial: "Ana Lima", criadoEm: iso(), atualizadoEm: iso() } });
  const ctx = { empresaId: e.id, nome: "Rita" };
  const hoje = new Date().toLocaleDateString("sv-SE", { timeZone: "America/Sao_Paulo" });
  const pedido = (mais: object = {}) => ({ id: randomUUID(), clienteId: cliente.id, dataCompetencia: hoje, descricao: "Pintura interna do salão", codigoServico: "070201", valor: 500, issRetido: false, ...mais });

  await teste("1. envia uma vez só, mesmo com clique repetido, e numera em sequência", async () => {
    const um = pedido();
    const a = await emitirNota(ctx, um, dep);
    const b = await emitirNota(ctx, um, dep);
    assert.deepEqual([a.status, b.id, a.numeroDps, a.teste], ["processando", a.id, 1, true]);
    assert.equal(enviados.length, 1);
    assert.equal(enviados[0].url, `/v2/nfsen?ref=${a.id}`);
    assert.deepEqual([enviados[0].corpo?.cpf_tomador, enviados[0].corpo?.valor_servico, enviados[0].corpo?.numero_dps], ["12345678909", 500, 1]);
    await assert.rejects(emitirNota(ctx, pedido(), dep), /aguardando/);
    assert.equal((await emitirNota(ctx, pedido({ valor: 501 }), dep)).numeroDps, 2);
  });

  await teste("2. consulta autoriza; cancelamento exige motivo e confirmação do emissor", async () => {
    const [, primeira] = await listarNotas(e.id);
    responder = () => [200, { status: "autorizado", numero: "42", url_danfse: "https://exemplo/x.pdf" }];
    assert.deepEqual([(await atualizarNota(ctx, primeira.id)).status, (await atualizarNota(ctx, primeira.id)).numero], ["autorizada", "42"]);
    await assert.rejects(cancelarNota(ctx, primeira.id, "curto"), /15/);
    responder = () => [200, { status: "erro_cancelamento", erros: [{ codigo: "V999", mensagem: "fora do prazo" }] }];
    await assert.rejects(cancelarNota(ctx, primeira.id, "Valor digitado errado na nota"), /fora do prazo/);
    responder = () => [200, { status: "cancelado" }];
    const c = await cancelarNota(ctx, primeira.id, "Valor digitado errado na nota");
    assert.deepEqual([c.status, c.numero], ["cancelada", "42"]);
  });

  await teste("3. recusa do emissor vira 'rejeitada' com o motivo; queda vira 'incerta' e a consulta falha não rebaixa", async () => {
    responder = () => [422, { codigo: "erro_validacao", mensagem: "código de serviço inválido" }];
    const r = await emitirNota(ctx, pedido({ valor: 10 }), dep);
    assert.deepEqual([r.status, r.mensagem], ["rejeitada", "código de serviço inválido"]);
    responder = () => [503, {}];
    const i = await emitirNota(ctx, pedido({ valor: 11 }), dep);
    assert.equal(i.status, "incerta");
    await assert.rejects(atualizarNota(ctx, i.id), /Sem resposta/);
    assert.equal((await listarNotas(e.id)).find((n) => n.id === i.id)?.status, "incerta");
  });

  await teste("4. outra empresa não emite, não vê e não mexe", async () => {
    const antes = enviados.length;
    await assert.rejects(emitirNota({ empresaId: outra.id, nome: "x" }, pedido(), dep), /não foi ativada/);
    assert.equal((await listarNotas(outra.id)).length, 0);
    assert.ok((await opcoesDaNota(outra.id)).pendencias.length > 0);
    const [n] = await listarNotas(e.id);
    await assert.rejects(atualizarNota({ empresaId: outra.id, nome: "x" }, n.id));
    assert.equal(enviados.length, antes);
  });
}

async function limpar() {
  const ids = (await prisma.empresa.findMany({ where: { razaoSocial: { startsWith: marca } }, select: { id: true } })).map((e) => e.id);
  const where = { empresaId: { in: ids } };
  await prisma.$transaction([prisma.notaServico.deleteMany({ where }), prisma.cliente.deleteMany({ where }), prisma.empresa.deleteMany({ where: { id: { in: ids } } })]);
}

main()
  .catch((e) => resultados.push({ nome: "preparação", ok: false, erro: e instanceof Error ? (e.stack ?? e.message) : String(e) }))
  .finally(async () => {
    emissor.close();
    await limpar().catch((e) => {
      console.error("limpeza falhou:", e);
      resultados.push({ nome: "limpeza", ok: false });
    });
    await prisma.$disconnect();
    for (const r of resultados) console.log(`${r.ok ? "ok  " : "FALHA"} ${r.nome}${r.erro ? `\n${r.erro}` : ""}`);
    console.log(`\n${resultados.filter((r) => r.ok).length}/${resultados.length} passaram`);
    process.exit(resultados.every((r) => r.ok) ? 0 : 1);
  });
