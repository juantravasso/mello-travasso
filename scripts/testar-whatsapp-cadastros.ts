import { createHash, randomBytes } from "node:crypto";
import assert from "node:assert/strict";
import { PrismaClient } from "@prisma/client";
import type Anthropic from "@anthropic-ai/sdk";
import type { MensagemRecebida } from "../src/lib/whatsapp/vinculo";
import { conversarComAssistente } from "../src/services/data/server/assistente/assistenteCore.server";
import type { ModeloAssistente } from "../src/services/ai/assistente.server";
import { gerarCodigoDeVinculo, tratarMensagemRecebida } from "../src/services/data/server/whatsappCore.server";
import { deCentavos } from "../src/lib/centavos";

// Cadastros, orçamento, nota de serviço e transferência entre contas pelo WhatsApp, tudo com SIM. IA e WhatsApp FALSOS; banco DEMO, descartável; apaga só o que criou.

const prisma = new PrismaClient();
const marca = `wca-${randomBytes(3).toString("hex")}`;
const iso = () => new Date().toISOString();
const resultados: { nome: string; ok: boolean; erro?: string }[] = [];
async function executar(nome: string, corpo: () => Promise<void>): Promise<void> {
  try {
    await corpo();
    resultados.push({ nome, ok: true });
  } catch (e) {
    resultados.push({ nome, ok: false, erro: e instanceof Error ? (e.stack ?? e.message) : String(e) });
  }
}

// Cada cenário usa a própria empresa: rodam até 6 ao mesmo tempo.
const paralelos: (() => Promise<void>)[] = [];
const teste = async (nome: string, corpo: () => Promise<void>) => void paralelos.push(() => executar(nome, corpo));
async function rodarTodos(): Promise<void> {
  await Promise.all(Array.from({ length: 6 }, async () => { for (let t = paralelos.shift(); t; t = paralelos.shift()) await t(); }));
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

const confirmar = async (chatId: string, fala: string, nome: string, args: unknown) => {
  const r = await dizer(chatId, fala, { nome, args });
  assert.deepEqual(r.falhas, []);
  assert.match(r.resposta, /\*SIM\*/);
  return { resumo: r.resposta, ...(await dizer(chatId, "sim")) };
};

async function main() {
  await teste("1. cadastrar cliente por CPF: pede o que falta, recusa documento inválido ou repetido e grava com SIM", async () => {
    const c = await criarConta();
    assert.match((await dizer(c.chatId, "cadastra o João", { nome: "cadastrar_cliente", args: { documento: "529.982.247-25" } })).falhas[0]!, /Qual é o nome/);
    assert.match((await dizer(c.chatId, "cadastra", { nome: "cadastrar_cliente", args: { documento: "111.111.111-11", nome: "Fulano" } })).falhas[0]!, /não é válido/);
    const r = await confirmar(c.chatId, "cadastra João Silva, CPF 529.982.247-25, tel 21988050345", "cadastrar_cliente", { documento: "529.982.247-25", nome: "João Silva", telefone: "21988050345", cidade: "Duque de Caxias", estado: "rj" });
    assert.match(r.resumo, /CPF: 52998224725/);
    assert.match(r.resposta, /código 1/);
    const cli = await prisma.cliente.findFirstOrThrow({ where: { empresaId: c.empresaId } });
    assert.deepEqual([cli.documento, cli.razaoSocial, cli.tipoPessoa, cli.estado, cli.telefone], ["52998224725", "João Silva", "pf", "RJ", "21988050345"]);
    assert.match((await dizer(c.chatId, "de novo", { nome: "cadastrar_cliente", args: { documento: "52998224725", nome: "João" } })).falhas[0]!, /Já existe um cliente/);
    const b = await dizer(c.chatId, "tenho o joão?", { nome: "buscar_cliente", args: { busca: "joão" } });
    assert.deepEqual(b.falhas, []);
  });

  await teste("2. cadastrar fornecedor: nome repetido vira aviso; grava com SIM", async () => {
    const c = await criarConta();
    await confirmar(c.chatId, "cadastra o fornecedor Ferragem Central", "cadastrar_fornecedor", { nome: "Ferragem Central", telefone: "2133334444" });
    assert.equal((await prisma.fornecedor.findFirstOrThrow({ where: { empresaId: c.empresaId } })).nome, "Ferragem Central");
    assert.match((await dizer(c.chatId, "de novo", { nome: "cadastrar_fornecedor", args: { nome: "ferragem central" } })).falhas[0]!, /Já existe/);
    assert.match((await dizer(c.chatId, "doc ruim", { nome: "cadastrar_fornecedor", args: { nome: "X", documento: "123" } })).falhas[0]!, /não é válido/);
  });

  await teste("3. transferência entre contas: grava com SIM; mesma conta, data futura e conta desconhecida viram pergunta", async () => {
    const c = await criarConta();
    const nova = (nome: string) => prisma.contaBancaria.create({ data: { empresaId: c.empresaId, nome, tipo: "banco", saldoInicialCentavos: 100000, dataSaldoInicial: "2026-01-01", criadoEm: iso() } });
    const [a, b] = [await nova("Itaú"), await nova("Caixa da obra")];
    assert.match((await dizer(c.chatId, "x", { nome: "transferir_entre_contas", args: { origem: "itaú", destino: "itaú", valor: 10 } })).falhas[0]!, /mesma conta/);
    assert.match((await dizer(c.chatId, "x", { nome: "transferir_entre_contas", args: { origem: "itaú", destino: "caixa", valor: 10, data: "2099-01-01" } })).falhas[0]!, /futuro/);
    assert.match((await dizer(c.chatId, "x", { nome: "transferir_entre_contas", args: { origem: "nubank", destino: "caixa", valor: 10 } })).falhas[0]!, /qual conta/i);
    const r = await confirmar(c.chatId, "passa 500 do itaú pro caixa", "transferir_entre_contas", { origem: "itaú", destino: "caixa", valor: 500, descricao: "troco" });
    assert.match(r.resumo, /não conta como despesa/i);
    const t = await prisma.transferenciaBancaria.findFirstOrThrow({ where: { empresaId: c.empresaId } });
    assert.deepEqual([t.origemId, t.destinoId, deCentavos(t.valorCentavos)], [a.id, b.id, 500]);
  });

  await teste("4. orçamento: criar, marcar enviado, aprovar em 2 parcelas criando o projeto; aprovar de novo é recusado", async () => {
    const c = await criarConta();
    await confirmar(c.chatId, "cadastra Maria", "cadastrar_cliente", { documento: "529.982.247-25", nome: "Maria Souza" });
    assert.match((await dizer(c.chatId, "orça", { nome: "criar_orcamento", args: { cliente: "pedro", titulo: "Pintura", itens: [{ descricao: "Pintura", valor_unitario: 100 }] } })).falhas[0]!, /Não há cliente/);
    const r = await confirmar(c.chatId, "orçamento de pintura pra Maria: mão de obra 3000 e 2 latas de tinta a 250", "criar_orcamento", {
      cliente: "maria",
      titulo: "Pintura do apartamento 302",
      itens: [{ descricao: "Mão de obra", valor_unitario: 3000 }, { tipo: "material", descricao: "Lata de tinta", quantidade: 2, unidade: "un", valor_unitario: 250 }],
      desconto: 100,
      prazo: "10 dias",
    });
    assert.match(r.resumo, /Total: R\$\s?3\.400,00/);
    assert.match(r.resposta, /Orçamento nº 1/);
    const orc = await prisma.orcamento.findFirstOrThrow({ where: { empresaId: c.empresaId } });
    assert.equal(deCentavos(orc.totalCentavos), 3400);

    await confirmar(c.chatId, "mandei pra ela", "responder_orcamento", { orcamento: 1, status: "enviado" });
    assert.equal((await prisma.orcamento.findFirstOrThrow({ where: { empresaId: c.empresaId } })).status, "enviado");

    assert.match((await dizer(c.chatId, "aprova", { nome: "aprovar_orcamento", args: { orcamento: 1, parcelas: 2, primeiro_vencimento: "2027-01-31" } })).falhas[0]!, /projeto_novo/);
    const ap = await confirmar(c.chatId, "aprovou, projeto Apto 302, 2x", "aprovar_orcamento", { orcamento: 1, projeto_novo: "Apto 302", parcelas: 2, primeiro_vencimento: "2027-01-31" });
    assert.match(ap.resumo, /Parcela 1\/2: R\$\s?1\.700,00 em 31\/01\/2027/);
    assert.match(ap.resumo, /Parcela 2\/2: R\$\s?1\.700,00 em 28\/02\/2027/);
    const contas = await prisma.contaFinanceira.findMany({ where: { empresaId: c.empresaId, tipo: "receber" }, orderBy: { dataVencimento: "asc" } });
    assert.deepEqual(contas.map((x) => [x.dataVencimento, deCentavos(x.valorCentavos), x.status]), [["2027-01-31", 1700, "em_aberto"], ["2027-02-28", 1700, "em_aberto"]]);
    assert.equal((await prisma.obra.findFirstOrThrow({ where: { empresaId: c.empresaId, nome: "Apto 302" } })).status, "em_andamento");
    assert.match((await dizer(c.chatId, "de novo", { nome: "aprovar_orcamento", args: { orcamento: 1, projeto_novo: "Outro", primeiro_vencimento: "2027-03-01" } })).falhas[0]!, /já está como aprovado/);
    assert.match((await dizer(c.chatId, "x", { nome: "responder_orcamento", args: { orcamento: 99, status: "recusado" } })).falhas[0]!, /Não há orçamento nº 99/);
  });

  await teste("5. orçamento recusado com motivo; aprovar em projeto que não existe vira pergunta", async () => {
    const c = await criarConta();
    await confirmar(c.chatId, "cadastra", "cadastrar_cliente", { documento: "529.982.247-25", nome: "Cliente Teste" });
    await confirmar(c.chatId, "orça", "criar_orcamento", { cliente: "teste", titulo: "Reforma do banheiro", itens: [{ descricao: "Reforma", valor_unitario: 5000 }] });
    assert.match((await dizer(c.chatId, "x", { nome: "aprovar_orcamento", args: { orcamento: 1, projeto_existente: "lua", primeiro_vencimento: "2027-01-10" } })).falhas[0]!, /Não achei um único projeto/);
    await confirmar(c.chatId, "ela recusou, achou caro", "responder_orcamento", { orcamento: 1, status: "recusado", motivo: "achou caro" });
    const o = await prisma.orcamento.findFirstOrThrow({ where: { empresaId: c.empresaId } });
    assert.deepEqual([o.status, o.motivoRecusa], ["recusado", "achou caro"]);
  });

  await teste("6. nota de serviço: sem emissor ativado a proposta já avisa, antes do SIM; sem nota para consultar ou cancelar vira aviso", async () => {
    const c = await criarConta();
    await confirmar(c.chatId, "cadastra", "cadastrar_cliente", { documento: "529.982.247-25", nome: "Cliente Nota" });
    const e = await dizer(c.chatId, "emite nota de 1000 pro cliente nota, serviço de pintura de parede", { nome: "emitir_nota_servico", args: { cliente: "nota", descricao: "Serviço de pintura de parede", valor: 1000 } });
    assert.match(e.falhas[0]!, /Ainda não dá para emitir/);
    assert.equal(await prisma.notaServico.count({ where: { empresaId: c.empresaId } }), 0);
    assert.match((await dizer(c.chatId, "como está a nota", { nome: "consultar_nota_servico", args: {} })).falhas[0]!, /Não há nota/);
    assert.match((await dizer(c.chatId, "cancela a nota", { nome: "cancelar_nota_servico", args: { justificativa: "emitida para o cliente errado" } })).falhas[0]!, /Não há nota autorizada/);
  });

  await teste("8. PDF do orçamento: vai para a conversa de quem pediu; falha no envio não diz que mandou", async () => {
    const c = await criarConta();
    await confirmar(c.chatId, "cadastra Maria", "cadastrar_cliente", { documento: "529.982.247-25", nome: "Maria Souza" });
    await confirmar(c.chatId, "orça pintura", "criar_orcamento", { cliente: "maria", titulo: "Pintura", itens: [{ descricao: "Mão de obra", valor_unitario: 3000 }], desconto: 200 });
    const pedir = async (enviarArquivo?: (chat: string, a: { nome: string; mimetype: string; base64: string }) => Promise<void>) => {
      const respostas: string[] = [];
      const f = ia("enviar_orcamento_pdf", { orcamento: 1 });
      await conversarComAssistente(msg(c.chatId, "me envie o pdf do orçamento"), { modelo: f.modelo, enviar: async (_c, t) => void respostas.push(t), enviarArquivo });
      return { falhas: f.falhas, resposta: respostas.join("\n") };
    };
    const enviados: { chat: string; nome: string; mimetype: string; base64: string }[] = [];
    const r = await pedir(async (chat, a) => void enviados.push({ chat, ...a }));
    assert.deepEqual(r.falhas, []);
    assert.match(r.resposta, /PDF do orçamento nº 1 \(Maria Souza, R\$\s?2\.800,00\)/);
    assert.deepEqual([enviados.length, enviados[0]!.chat, enviados[0]!.nome, enviados[0]!.mimetype], [1, c.chatId, "Orcamento-1.pdf", "application/pdf"]);
    assert.match(Buffer.from(enviados[0]!.base64, "base64").toString("latin1"), /^%PDF-1\.4[\s\S]*Maria Souza[\s\S]*2\.800,00[\s\S]*%%EOF/);
    assert.match((await pedir(async () => Promise.reject(new Error("500")))).falhas[0]!, /não pôde ser enviado/);
  });

  await teste("7. quem não tem o módulo não usa a ferramenta", async () => {
    const m = await criarConta({ papel: "membro", modulos: ["contas_pagar"] });
    for (const [nome, args] of [["cadastrar_cliente", { documento: "52998224725", nome: "X" }], ["criar_orcamento", { cliente: "x", titulo: "abc", itens: [{ descricao: "a", valor_unitario: 1 }] }], ["transferir_entre_contas", { origem: "a", destino: "b", valor: 1 }], ["emitir_nota_servico", {}]] as const) {
      assert.match((await dizer(m.chatId, "x", { nome, args })).falhas[0]!, /não disponível/, nome);
    }
  });
  await rodarTodos();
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
    resultados.sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR", { numeric: true }));
    for (const r of resultados) console.log(`${r.ok ? "ok    " : "FALHOU"} ${r.nome}${r.erro ? `\n         ${r.erro}` : ""}`);
    const falhas = resultados.filter((r) => !r.ok).length;
    console.log(`\n${resultados.length - falhas}/${resultados.length} cenários passaram. Empresas que sobraram: ${sobraram}.`);
    process.exit(falhas === 0 && sobraram === 0 ? 0 : 1);
  });
