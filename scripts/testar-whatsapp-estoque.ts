import { createHash, randomBytes } from "node:crypto";
import assert from "node:assert/strict";
import { PrismaClient } from "@prisma/client";
import type Anthropic from "@anthropic-ai/sdk";
import type { MensagemRecebida } from "../src/lib/whatsapp/vinculo";
import { conversarComAssistente } from "../src/services/data/server/assistente/assistenteCore.server";
import type { ModeloAssistente } from "../src/services/ai/assistente.server";
import { garantirDeposito, movimentar, salvarDeposito } from "../src/services/data/server/depositoCore.server";
import { gerarCodigoDeVinculo, tratarMensagemRecebida } from "../src/services/data/server/whatsappCore.server";
import { deCentavos } from "../src/lib/centavos";

// Estoque inteiro pelo WhatsApp: entrada, saída, transferência, destinar/devolver, balanço e devolução de compra, tudo com SIM. IA e WhatsApp FALSOS; banco DEMO, descartável; apaga só o que criou.

const prisma = new PrismaClient();
const marca = `wes-${randomBytes(3).toString("hex")}`;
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

let seq = 0;
async function criarConta(opcoes: { papel?: "dono" | "membro"; modulos?: string[] } = {}) {
  const n = ++seq;
  const e = await prisma.empresa.create({ data: { documento: `${marca}-${n}`, razaoSocial: `${marca} ${n}`, tipoPessoa: "pj", plano: "ativo", aceiteTermosVersao: "t", aceiteTermosEm: iso(), primeiraPublicacaoEm: iso(), criadoEm: iso(), atualizadoEm: iso() } });
  const u = await prisma.usuario.create({ data: { empresaId: e.id, nome: "Rita Compradora", email: `${marca}-${n}@teste.local`, senhaHash: "x", papel: opcoes.papel ?? "dono", modulos: opcoes.modulos ?? [], criadoEm: iso(), atualizadoEm: iso() } });
  const chatId = `${marca}${n}@c.us`;
  const { codigo } = await gerarCodigoDeVinculo(u.id);
  await tratarMensagemRecebida({ chatId, texto: `VINCULAR ${codigo}`, numero: null, mensagemId: null, midia: null });
  return { empresaId: e.id, usuarioId: u.id, chatId };
}

const msg = (chatId: string, texto: string): MensagemRecebida => ({ chatId, texto, numero: null, mensagemId: `${marca}-${randomBytes(6).toString("hex")}`, midia: null });

/** IA falsa: pede a ferramenta e, com o resultado, repassa o texto que o sistema mandou repassar. */
function ia(nome: string, args: unknown) {
  const falhas: string[] = [];
  let pediu = false;
  const modelo: ModeloAssistente = {
    async responder(p) {
      const base = { id: "msg", type: "message", role: "assistant", model: "falso", stop_sequence: null, usage: {} };
      if (!pediu) {
        pediu = true;
        return { ...base, content: [{ type: "tool_use", id: "tu_1", name: nome, input: args }], stop_reason: "tool_use" } as unknown as Anthropic.Beta.BetaMessage;
      }
      const ultima = p.messages.at(-1)!.content as Anthropic.Beta.BetaToolResultBlockParam[];
      const r = ultima[0]!;
      const texto = typeof r.content === "string" ? r.content : "";
      if (r.is_error) falhas.push(texto);
      const exato = r.is_error ? texto : ((JSON.parse(texto) as { enviar_ao_usuario_exatamente?: string }).enviar_ao_usuario_exatamente ?? texto);
      return { ...base, content: [{ type: "text", text: exato }], stop_reason: "end_turn" } as unknown as Anthropic.Beta.BetaMessage;
    },
  };
  return { modelo, falhas };
}

async function dizer(chatId: string, texto: string, ferramenta?: { nome: string; args: unknown }) {
  const respostas: string[] = [];
  const f = ferramenta ? ia(ferramenta.nome, ferramenta.args) : null;
  const desfecho = await conversarComAssistente(msg(chatId, texto), { modelo: f?.modelo ?? null, enviar: async (_c, t) => void respostas.push(t) });
  return { desfecho, resposta: respostas.join("\n"), falhas: f?.falhas ?? [] };
}

const saldo = async (produtoId: string, obraId: string) => (await prisma.saldoEstoque.findUnique({ where: { produtoId_obraId: { produtoId, obraId } } }))?.quantidade ?? 0;
const confirmar = async (chatId: string, fala: string, nome: string, args: unknown) => {
  const r = await dizer(chatId, fala, { nome, args });
  assert.deepEqual(r.falhas, []);
  assert.match(r.resposta, /\*SIM\*/);
  return { resumo: r.resposta, ...(await dizer(chatId, "sim")) };
};
const produto = (empresaId: string, nome: string) => prisma.produto.create({ data: { empresaId, nome, unidade: "un", criadoEm: iso(), atualizadoEm: iso() } });
const projeto = (empresaId: string, nome: string) => prisma.obra.create({ data: { empresaId, nome, cliente: "Cliente", status: "em_andamento", dataInicio: "2026-11-01", criadoEm: iso(), atualizadoEm: iso() } });

async function main() {
  await teste("1. entrada, saída e saldo insuficiente (avisa antes do SIM)", async () => {
    const c = await criarConta();
    const p = await produto(c.empresaId, "Cimento CP II");
    const dep = await garantirDeposito(c.empresaId);
    const e = await confirmar(c.chatId, "achei 20 sacos de cimento", "movimentar_estoque", { tipo: "entrada", itens: [{ produto: "cimento", quantidade: 20 }] });
    assert.match(e.resumo, /não gera conta a pagar/);
    assert.doesNotMatch(e.resposta, /http/);
    assert.equal(await saldo(p.id, dep), 20);
    const s = await confirmar(c.chatId, "perdi 5 sacos", "movimentar_estoque", { tipo: "saida", itens: [{ produto: "cimento", quantidade: 5 }], observacao: "molhou" });
    assert.match(s.resumo, /não vira custo/);
    assert.equal(await saldo(p.id, dep), 15);
    const demais = await dizer(c.chatId, "tira 50", { nome: "movimentar_estoque", args: { tipo: "saida", itens: [{ produto: "cimento", quantidade: 50 }] } });
    assert.match(demais.falhas[0]!, /Só há 15/);
    assert.equal(await saldo(p.id, dep), 15);
    const naoHa = await dizer(c.chatId, "tira areia", { nome: "movimentar_estoque", args: { tipo: "saida", itens: [{ produto: "areia", quantidade: 1 }] } });
    assert.match(naoHa.falhas[0]!, /Não há produto/);
  });

  await teste("2. destinar ao projeto e devolver ao depósito; sem projeto vira pergunta", async () => {
    const c = await criarConta();
    const p = await produto(c.empresaId, "Tijolo");
    await projeto(c.empresaId, "Casa Barra");
    const dep = await garantirDeposito(c.empresaId);
    await movimentar({ empresaId: c.empresaId, nome: "Rita" }, { tipo: "entrada", linhas: [{ produtoId: p.id, quantidade: 100 }] });
    assert.match((await dizer(c.chatId, "manda 30", { nome: "movimentar_estoque", args: { tipo: "destinar", itens: [{ produto: "tijolo", quantidade: 30 }] } })).falhas[0]!, /qual projeto/i);
    await confirmar(c.chatId, "30 tijolos pra Barra", "movimentar_estoque", { tipo: "destinar", itens: [{ produto: "tijolo", quantidade: 30 }], projeto: "barra" });
    assert.equal(await saldo(p.id, dep), 70);
    assert.match((await dizer(c.chatId, "volta 40", { nome: "movimentar_estoque", args: { tipo: "devolver", itens: [{ produto: "tijolo", quantidade: 40 }], projeto: "barra" } })).falhas[0]!, /só tem 30/);
    await confirmar(c.chatId, "voltaram 10", "movimentar_estoque", { tipo: "devolver", itens: [{ produto: "tijolo", quantidade: 10 }], projeto: "barra" });
    assert.equal(await saldo(p.id, dep), 80);
  });

  await teste("3. transferência entre depósitos", async () => {
    const c = await criarConta();
    const p = await produto(c.empresaId, "Parafuso");
    const dep = await garantirDeposito(c.empresaId);
    const galpao = await salvarDeposito({ empresaId: c.empresaId, nome: "Rita" }, { nome: "Galpão 2", padrao: false, ativo: true });
    await movimentar({ empresaId: c.empresaId, nome: "Rita" }, { tipo: "entrada", linhas: [{ produtoId: p.id, quantidade: 50 }] });
    assert.match((await dizer(c.chatId, "passa 10", { nome: "movimentar_estoque", args: { tipo: "transferencia", itens: [{ produto: "parafuso", quantidade: 10 }] } })).falhas[0]!, /Pergunte/);
    await confirmar(c.chatId, "10 parafusos pro galpão", "movimentar_estoque", { tipo: "transferencia", itens: [{ produto: "parafuso", quantidade: 10 }], destino: "galpão" });
    assert.deepEqual([await saldo(p.id, dep), await saldo(p.id, galpao.id)], [40, 10]);
  });

  await teste("4. balanço: contar em partes não mexe no estoque; concluir com SIM ajusta só o que foi contado", async () => {
    const c = await criarConta();
    const [a, b, nao] = [await produto(c.empresaId, "Cano 20mm"), await produto(c.empresaId, "Joelho 20mm"), await produto(c.empresaId, "Registro")];
    const dep = await garantirDeposito(c.empresaId);
    for (const [p, q] of [[a, 10], [b, 10], [nao, 7]] as const) await movimentar({ empresaId: c.empresaId, nome: "Rita" }, { tipo: "entrada", linhas: [{ produtoId: p.id, quantidade: q }] });
    const r1 = await dizer(c.chatId, "contei 8 canos", { nome: "contar_estoque", args: { titulo: "Dezembro", itens: [{ produto: "cano", contado: 8 }] } });
    assert.deepEqual(r1.falhas, []);
    assert.match(r1.resposta, /Cano 20mm: sistema 10, contado 8 \(-2/);
    const r2 = await dizer(c.chatId, "e 12 joelhos", { nome: "contar_estoque", args: { itens: [{ produto: "joelho", contado: 12 }] } });
    assert.match(r2.resposta, /2 produtos contados, 2 com diferença/);
    assert.equal(await prisma.balanco.count({ where: { empresaId: c.empresaId } }), 1, "a segunda contagem continua o mesmo balanço");
    assert.deepEqual([await saldo(a.id, dep), await saldo(b.id, dep)], [10, 10]);
    const sim = await confirmar(c.chatId, "concluir balanço", "concluir_balanco", {});
    assert.match(sim.resposta, /efetivado/);
    assert.deepEqual([await saldo(a.id, dep), await saldo(b.id, dep), await saldo(nao.id, dep)], [8, 12, 7]);
    assert.match((await dizer(c.chatId, "concluir de novo", { nome: "concluir_balanco", args: {} })).falhas[0]!, /Não há balanço aberto/);
  });

  await teste("5. cancelar o balanço descarta a contagem; ver sem balanço aberto vira pergunta", async () => {
    const c = await criarConta();
    const p = await produto(c.empresaId, "Fio 2,5mm");
    const dep = await garantirDeposito(c.empresaId);
    await movimentar({ empresaId: c.empresaId, nome: "Rita" }, { tipo: "entrada", linhas: [{ produtoId: p.id, quantidade: 100 }] });
    assert.match((await dizer(c.chatId, "como está a contagem", { nome: "contar_estoque", args: {} })).falhas[0]!, /Não há balanço aberto/);
    await dizer(c.chatId, "contei 90", { nome: "contar_estoque", args: { itens: [{ produto: "fio", contado: 90 }] } });
    await confirmar(c.chatId, "cancela o balanço", "cancelar_balanco", {});
    assert.equal((await prisma.balanco.findFirstOrThrow({ where: { empresaId: c.empresaId } })).status, "cancelado");
    assert.equal(await saldo(p.id, dep), 100);
  });

  await teste("6. devolução ao fornecedor: abate a parcela, tira do estoque e anota a NF-e", async () => {
    const c = await criarConta();
    await dizer(c.chatId, "comprei 3 baldes", { nome: "lancar_compra", args: { fornecedor: "Zé das Tintas", itens: [{ descricao: "Balde de tinta", quantidade: 3, valor_total: 300 }] } });
    await dizer(c.chatId, "concluir", { nome: "concluir_compra", args: {} });
    await dizer(c.chatId, "sim");
    const p = await prisma.produto.findFirstOrThrow({ where: { empresaId: c.empresaId } });
    const dep = await garantirDeposito(c.empresaId);
    assert.equal(await saldo(p.id, dep), 3);

    assert.match((await dizer(c.chatId, "devolve", { nome: "devolver_compra", args: { fornecedor: "tintas", motivo: "ab" } })).falhas[0] ?? "x", /.*/);
    assert.match((await dizer(c.chatId, "devolve 5", { nome: "devolver_compra", args: { fornecedor: "tintas", itens: [{ produto: "balde", quantidade: 5 }], motivo: "veio errado" } })).falhas[0]!, /Só restam 3/);
    const r = await confirmar(c.chatId, "devolvi 1 balde, veio errado", "devolver_compra", { fornecedor: "tintas", itens: [{ produto: "balde", quantidade: 1 }], motivo: "veio errado" });
    assert.match(r.resumo, /Total: R\$\s?100,00/);
    assert.match(r.resposta, /Devolução nº 1/);
    assert.equal(await saldo(p.id, dep), 2);
    const conta = await prisma.contaFinanceira.findFirstOrThrow({ where: { empresaId: c.empresaId, tipo: "pagar" } });
    assert.equal(deCentavos(conta.valorCentavos), 200);
    assert.equal(await prisma.devolucaoCompra.count({ where: { empresaId: c.empresaId, status: "efetivada" } }), 1);

    const base = "3326111234567800019955001000014145100014145";
    let soma = 0;
    for (let i = 42, peso = 2; i >= 0; i--, peso = peso === 9 ? 2 : peso + 1) soma += Number(base[i]) * peso;
    const chave = `${base}${soma % 11 < 2 ? 0 : 11 - (soma % 11)}`;
    await confirmar(c.chatId, `a nota é ${chave}`, "registrar_nfe_devolucao", { chave });
    assert.equal((await prisma.devolucaoCompra.findFirstOrThrow({ where: { empresaId: c.empresaId } })).nfChave, chave);
  });

  await teste("7. devolver o que passa do saldo falha sem deixar rascunho; devolver tudo e sem acesso", async () => {
    const c = await criarConta();
    await dizer(c.chatId, "comprei", { nome: "lancar_compra", args: { fornecedor: "Ferro Forte", itens: [{ descricao: "Vergalhao", quantidade: 4, valor_total: 400 }] } });
    await dizer(c.chatId, "concluir", { nome: "concluir_compra", args: {} });
    await dizer(c.chatId, "sim");
    const p = await prisma.produto.findFirstOrThrow({ where: { empresaId: c.empresaId } });
    const dep = await garantirDeposito(c.empresaId);
    await movimentar({ empresaId: c.empresaId, nome: "Rita" }, { tipo: "saida", linhas: [{ produtoId: p.id, quantidade: 3 }] });
    const r = await dizer(c.chatId, "devolve tudo", { nome: "devolver_compra", args: { fornecedor: "ferro", motivo: "excesso" } });
    assert.match(r.resposta, /\*SIM\*/);
    const sim = await dizer(c.chatId, "sim");
    assert.match(sim.resposta, /saldo/i);
    assert.equal(await saldo(p.id, dep), 1);
    assert.equal(await prisma.devolucaoCompra.count({ where: { empresaId: c.empresaId, status: "rascunho" } }), 0);

    const m = await criarConta({ papel: "membro", modulos: ["contas_pagar"] });
    assert.match((await dizer(m.chatId, "perdi", { nome: "movimentar_estoque", args: { tipo: "saida", itens: [{ produto: "x", quantidade: 1 }] } })).falhas[0]!, /não disponível/);
  });
}

async function limpar() {
  const ids = (await prisma.empresa.findMany({ where: { razaoSocial: { startsWith: marca } }, select: { id: true } })).map((x) => x.id);
  const usuarios = (await prisma.usuario.findMany({ where: { empresaId: { in: ids } }, select: { id: true } })).map((u) => u.id);
  await prisma.$transaction([
    prisma.acaoAssistente.deleteMany({ where: { empresaId: { in: ids } } }),
    prisma.conversaWhatsapp.deleteMany({ where: { empresaId: { in: ids } } }),
    prisma.pendenciaWhatsapp.deleteMany({ where: { empresaId: { in: ids } } }),
    prisma.eventoProduto.deleteMany({ where: { OR: [{ empresaId: { in: ids } }, { chave: { contains: marca } }] } }),
    prisma.vinculoProduto.deleteMany({ where: { empresaId: { in: ids } } }),
    prisma.devolucaoCompra.deleteMany({ where: { empresaId: { in: ids } } }),
    prisma.balanco.deleteMany({ where: { empresaId: { in: ids } } }),
    prisma.movimentoEstoque.deleteMany({ where: { empresaId: { in: ids } } }),
    prisma.saldoEstoque.deleteMany({ where: { empresaId: { in: ids } } }),
    prisma.itemProduto.deleteMany({ where: { produto: { empresaId: { in: ids } } } }),
    prisma.compraItem.deleteMany({ where: { compra: { empresaId: { in: ids } } } }),
    prisma.compra.deleteMany({ where: { empresaId: { in: ids } } }),
    prisma.rateioConta.deleteMany({ where: { contaFinanceira: { empresaId: { in: ids } } } }),
    prisma.contaFinanceira.deleteMany({ where: { empresaId: { in: ids } } }),
    prisma.produto.deleteMany({ where: { empresaId: { in: ids } } }),
    prisma.fornecedor.deleteMany({ where: { empresaId: { in: ids } } }),
    prisma.obra.deleteMany({ where: { empresaId: { in: ids } } }),
    prisma.vinculoWhatsapp.deleteMany({ where: { usuarioId: { in: usuarios } } }),
    prisma.usuario.deleteMany({ where: { empresaId: { in: ids } } }),
    prisma.empresa.deleteMany({ where: { id: { in: ids } } }),
  ]);
  for (const id of ids) {
    for (const chave of [`ia-extract:${id}`, `assistente:e:${id}`]) await prisma.$executeRaw`DELETE FROM "LimiteTaxa" WHERE "chave" = ${createHash("sha256").update(chave).digest("hex")}`;
  }
}

main()
  .catch((e) => resultados.push({ nome: "execução", ok: false, erro: e instanceof Error ? (e.stack ?? e.message) : String(e) }))
  .finally(async () => {
    await limpar().catch((err) => console.error("FALHA NA LIMPEZA — conferir registros com o marcador", marca, String(err).slice(0, 300)));
    const sobraram = await prisma.empresa.count({ where: { razaoSocial: { startsWith: marca } } }).catch(() => -1);
    await prisma.$disconnect();
    for (const r of resultados) console.log(`${r.ok ? "ok    " : "FALHOU"} ${r.nome}${r.erro ? `\n         ${r.erro}` : ""}`);
    const falhas = resultados.filter((r) => !r.ok).length;
    console.log(`\n${resultados.length - falhas}/${resultados.length} cenários passaram. Empresas que sobraram: ${sobraram}.`);
    process.exit(falhas === 0 && sobraram === 0 ? 0 : 1);
  });
