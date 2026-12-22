import { createHash, randomBytes } from "node:crypto";
import assert from "node:assert/strict";
import { PrismaClient } from "@prisma/client";
import type Anthropic from "@anthropic-ai/sdk";
import type { MensagemRecebida } from "../src/lib/whatsapp/vinculo";
import { conversarComAssistente } from "../src/services/data/server/assistente/assistenteCore.server";
import type { ModeloAssistente } from "../src/services/ai/assistente.server";
import { gerarCodigoDeVinculo, tratarMensagemRecebida } from "../src/services/data/server/whatsappCore.server";

// Relatórios resumidos no chat (só consulta). IA e WhatsApp FALSOS; banco DEMO, descartável; apaga só o que criou.

const prisma = new PrismaClient();
const marca = `wre-${randomBytes(3).toString("hex")}`;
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

async function main() {
  const c = await criarConta();
  const obra = await prisma.obra.create({ data: { empresaId: c.empresaId, nome: "Apto 302", cliente: "Ana", status: "em_andamento", dataInicio: "2026-11-01", orcamentoPrevistoCentavos: 500000, criadoEm: iso(), atualizadoEm: iso() } });
  const hoje = new Date().toLocaleDateString("sv-SE", { timeZone: "America/Sao_Paulo" });
  const conta = (dados: Record<string, unknown>) =>
    prisma.contaFinanceira.create({ data: { empresaId: c.empresaId, dataLancamento: hoje, dataVencimento: hoje, status: "em_aberto", favorecidoOuCliente: "x", descricao: "x", comprovanteUrl: "", criadoEm: iso(), atualizadoEm: iso(), ...dados } as never });
  await conta({ tipo: "pagar", obraId: obra.id, valorCentavos: 25000, favorecidoOuCliente: "Casa do Prego", descricao: "Pregos" });
  await conta({ tipo: "pagar", valorCentavos: 10000, favorecidoOuCliente: "Energia SA", descricao: "Luz" });
  await conta({ tipo: "receber", obraId: obra.id, valorCentavos: 80000, favorecidoOuCliente: "Ana", descricao: "Parcela" });

  await teste("1. contas a pagar do mês: totais e itens, texto pronto e sem link", async () => {
    const r = await dizer(c.chatId, "contas a pagar do mês", { nome: "relatorio", args: { nome: "contas_a_pagar" } });
    assert.deepEqual(r.falhas, []);
    assert.match(r.resposta, /Contas a pagar/);
    assert.match(r.resposta, /Casa do Prego/);
    assert.match(r.resposta, /Energia SA/);
    assert.doesNotMatch(r.resposta, /http/);
  });

  await teste("2. projetos, clientes, produtos e funcionários respondem (mesmo sem dados)", async () => {
    const p = await dizer(c.chatId, "projetos", { nome: "relatorio", args: { nome: "projetos" } });
    assert.match(p.resposta, /Apto 302/);
    for (const nome of ["clientes", "fornecedores", "produtos", "funcionarios", "contas_a_receber"]) {
      const r = await dizer(c.chatId, nome, { nome: "relatorio", args: { nome } });
      assert.deepEqual(r.falhas, [], nome);
      assert.ok(r.resposta.length > 10, nome);
    }
  });

  await teste("3. compras e devoluções do período", async () => {
    await dizer(c.chatId, "comprei", { nome: "lancar_compra", args: { fornecedor: "Ferro Forte", itens: [{ descricao: "Vergalhao", quantidade: 4, valor_total: 400 }] } });
    await dizer(c.chatId, "concluir", { nome: "concluir_compra", args: {} });
    await dizer(c.chatId, "sim");
    const r = await dizer(c.chatId, "compras do mês", { nome: "relatorio", args: { nome: "compras" } });
    assert.match(r.resposta, /Ferro Forte/);
    assert.match(r.resposta, /1 compras/);
    const d = await dizer(c.chatId, "devoluções", { nome: "relatorio", args: { nome: "devolucoes" } });
    assert.match(d.resposta, /0 devoluções/);
    assert.match(d.resposta, /Nada no período/);
  });

  await teste("4. período fora do mês e período invertido", async () => {
    const r = await dizer(c.chatId, "contas a pagar de 2020", { nome: "relatorio", args: { nome: "contas_a_pagar", de: "2020-01-01", ate: "2020-01-31" } });
    assert.match(r.resposta, /Nada no período/);
    const e = await dizer(c.chatId, "x", { nome: "relatorio", args: { nome: "contas_a_pagar", de: "2020-02-01", ate: "2020-01-31" } });
    assert.ok(e.falhas.length > 0);
  });

  await teste("5. fluxo de caixa: totais do período e vencidos", async () => {
    const r = await dizer(c.chatId, "fluxo dos próximos dias", { nome: "fluxo_de_caixa", args: {} });
    assert.deepEqual(r.falhas, []);
    assert.match(r.resposta, /Fluxo de caixa/);
    assert.match(r.resposta, /a receber R\$\s?800,00/);
    assert.match(r.resposta, /a pagar R\$\s?750,00/);
  });

  await teste("6. quem não tem o módulo não vê o relatório", async () => {
    const m = await criarConta({ papel: "membro", modulos: ["contas_pagar"] });
    assert.match((await dizer(m.chatId, "x", { nome: "relatorio", args: { nome: "funcionarios" } })).falhas[0]!, /não tem acesso/);
    assert.match((await dizer(m.chatId, "x", { nome: "relatorio", args: { nome: "compras" } })).falhas[0]!, /não tem acesso/);
    assert.match((await dizer(m.chatId, "x", { nome: "fluxo_de_caixa", args: {} })).falhas[0]!, /não disponível/);
    assert.match((await dizer(m.chatId, "x", { nome: "relatorio", args: { nome: "contas_a_pagar" } })).resposta, /Contas a pagar/);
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
    prisma.notaServico.deleteMany({ where: { empresaId: { in: ids } } }),
    prisma.transferenciaBancaria.deleteMany({ where: { empresaId: { in: ids } } }),
    prisma.orcamento.deleteMany({ where: { empresaId: { in: ids } } }),
    prisma.cliente.deleteMany({ where: { empresaId: { in: ids } } }),
    prisma.contaBancaria.deleteMany({ where: { empresaId: { in: ids } } }),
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
