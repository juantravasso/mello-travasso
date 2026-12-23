import { createHash, randomBytes } from "node:crypto";
import assert from "node:assert/strict";
import { PrismaClient } from "@prisma/client";
import type Anthropic from "@anthropic-ai/sdk";
import type { MensagemRecebida } from "../src/lib/whatsapp/vinculo";
import { conversarComAssistente } from "../src/services/data/server/assistente/assistenteCore.server";
import type { ModeloAssistente } from "../src/services/ai/assistente.server";
import { processarFotoRecebida, type DependenciasFoto } from "../src/services/data/server/whatsappCompraCore.server";
import { gerarCodigoDeVinculo, tratarMensagemRecebida } from "../src/services/data/server/whatsappCore.server";
import { deCentavos } from "../src/lib/centavos";

// Compra de mercadoria e despesas inteiras pelo WhatsApp: XML na conversa (ou lançamento sem nota), ajustes pelo assistente e
// efetivação com SIM. IA e WhatsApp FALSOS; banco DEMO, descartável; apaga só o que criou.

const prisma = new PrismaClient();
const marca = `wac-${randomBytes(3).toString("hex")}`;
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
const arquivo = (chatId: string): MensagemRecebida => ({ ...msg(chatId, ""), midia: { tipo: "outra", url: null, mimetype: "text/xml" } });

const CHAVE = "33261112345678000199550010000141451000141451";
const XML = `<?xml version="1.0" encoding="UTF-8"?><nfeProc><NFe><infNFe Id="NFe${CHAVE}" versao="4.00">
<ide><nNF>14145</nNF><serie>1</serie><dhEmi>2026-11-30T10:00:00-03:00</dhEmi></ide>
<emit><CNPJ>12345678000199</CNPJ><xNome>FOUR DISTRIBUIDORA LTDA</xNome></emit>
<det nItem="1"><prod><cProd>AG12</cProd><cEAN>SEM GTIN</cEAN><xProd>AGUA CX C/12</xProd><NCM>22011000</NCM><uCom>CX</uCom><qCom>2.0000</qCom><vUnCom>24.00</vUnCom><vProd>48.00</vProd></prod></det>
<det nItem="2"><prod><cProd>CIM</cProd><cEAN>SEM GTIN</cEAN><xProd>CIMENTO CP II 50KG</xProd><NCM>25232910</NCM><uCom>SC</uCom><qCom>10.0000</qCom><vUnCom>40.00</vUnCom><vProd>400.00</vProd></prod></det>
<total><ICMSTot><vProd>448.00</vProd><vFrete>0.00</vFrete><vSeg>0.00</vSeg><vDesc>0.00</vDesc><vNF>448.00</vNF></ICMSTot></total>
</infNFe></NFe></nfeProc>`;

const enviadas: string[] = [];
const deps = (xml: string): DependenciasFoto => ({
  baixar: async () => ({ base64: Buffer.from(xml).toString("base64"), mimetype: "text/xml", bytes: xml.length }),
  extrair: async () => {
    throw new Error("XML não usa IA");
  },
  responder: async (_c, t) => void enviadas.push(t),
});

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

const compraDe = (empresaId: string) => prisma.compra.findFirstOrThrow({ where: { empresaId }, include: { itens: { orderBy: { ordem: "asc" } } }, orderBy: { numero: "desc" } });

async function main() {
  const c = await criarConta();
  const barra = await prisma.obra.create({ data: { empresaId: c.empresaId, nome: "Casa Barra", cliente: "Cliente", status: "em_andamento", dataInicio: "2026-11-01", criadoEm: iso(), atualizadoEm: iso() } });
  await prisma.produto.create({ data: { empresaId: c.empresaId, nome: "Agua mineral 500ml", unidade: "un", criadoEm: iso(), atualizadoEm: iso() } });

  await executar("1. XML na conversa vira rascunho, sem cadastrar produto nem mexer em estoque ou financeiro", async () => {
    assert.equal(await processarFotoRecebida(arquivo(c.chatId), deps(XML)), "rascunho");
    const compra = await compraDe(c.empresaId);
    assert.equal(compra.status, "rascunho");
    assert.equal(compra.origem, "xml");
    assert.equal(compra.chaveAcesso, CHAVE);
    assert.equal(deCentavos(compra.valorTotalCentavos), 448);
    assert.equal(await prisma.produto.count({ where: { empresaId: c.empresaId } }), 1);
    assert.equal(await prisma.contaFinanceira.count({ where: { empresaId: c.empresaId } }), 0);
    assert.match(enviadas.at(-1)!, /AGUA CX C\/12/);
    assert.match(enviadas.at(-1)!, /Qual produto é[\s\S]*a\) Agua mineral 500ml/, "a nota traz só parte do nome: pergunta");
    assert.doesNotMatch(enviadas.at(-1)!, /http/);
    assert.equal(await processarFotoRecebida(arquivo(c.chatId), deps(XML)), "nao_leu", "a mesma nota não entra de novo");
    assert.match(enviadas.at(-1)!, /já foi lançada/);
  });

  await executar("2. ajusta por conversa: produto, conversão, parte para um projeto e parcelas", async () => {
    const r = await dizer(c.chatId, "o 1 é água mineral, a caixa tem 12, 4 sacos de cimento pra Barra, em 2x a primeira dia 10/01", {
      nome: "ajustar_compra",
      args: {
        itens: [
          { item: 1, produto: "agua mineral", por_embalagem: 12 },
          { item: 2, dividir: [{ projeto: "barra", quantidade: 4 }] },
        ],
        parcelas: 2,
        primeiro_vencimento: "2027-01-10",
      },
    });
    assert.deepEqual(r.falhas, []);
    const compra = await compraDe(c.empresaId);
    assert.ok(compra.itens[0]!.produtoId);
    assert.equal(compra.itens[0]!.fatorConversao, 12);
    assert.deepEqual(compra.itens[1]!.destinos, [{ obraId: barra.id, quantidade: 4 }]);
    assert.equal((compra.parcelas as unknown[]).length, 2);
    assert.match(r.resposta, /1 CX = 12 no estoque \(24\)/);
    assert.match(r.resposta, /4 para Casa Barra/);
  });

  await executar("3. projeto ou item que não existe vira pergunta, sem mudar nada", async () => {
    const antes = JSON.stringify((await compraDe(c.empresaId)).itens.map((i) => i.destinos));
    const r = await dizer(c.chatId, "manda tudo pra obra lua", { nome: "ajustar_compra", args: { projeto_de_tudo: "Lua" } });
    assert.match(r.falhas[0]!, /Casa Barra/);
    assert.equal(JSON.stringify((await compraDe(c.empresaId)).itens.map((i) => i.destinos)), antes);
    assert.match((await dizer(c.chatId, "o 9 é cimento", { nome: "ajustar_compra", args: { itens: [{ item: 9, produto: "cimento" }] } })).falhas[0]!, /não existe o item 9/);
  });

  await executar("4. concluir pede SIM; o SIM cadastra o que falta, dá entrada no estoque e gera as parcelas", async () => {
    const r = await dizer(c.chatId, "concluir", { nome: "concluir_compra", args: {} });
    assert.match(r.resposta, /cadastrar 1 produto/);
    assert.match(r.resposta, /\*SIM\*/);
    assert.equal((await compraDe(c.empresaId)).status, "rascunho");
    const sim = await dizer(c.chatId, "sim");
    assert.equal(sim.desfecho, "executada");
    assert.match(sim.resposta, /efetivada/);
    assert.equal((await compraDe(c.empresaId)).status, "efetivada");
    const contas = await prisma.contaFinanceira.findMany({ where: { empresaId: c.empresaId }, orderBy: { dataVencimento: "asc" } });
    assert.deepEqual(contas.map((x) => [x.dataVencimento, x.status, deCentavos(x.valorCentavos)]), [["2027-01-10", "em_aberto", 224], ["2027-02-10", "em_aberto", 224]]);
    assert.equal(await prisma.produto.count({ where: { empresaId: c.empresaId } }), 2);
    const saldos = await prisma.saldoEstoque.findMany({ where: { produto: { empresaId: c.empresaId } }, include: { produto: true } });
    assert.equal(saldos.filter((s) => s.produto.nome === "Agua mineral 500ml").reduce((t, s) => t + s.quantidade, 0), 24);
  });

  await executar("5. sem nota: conta o que comprou, um vencimento só, já pago", async () => {
    const d = await criarConta();
    const r = await dizer(d.chatId, "comprei 3 baldes de tinta por 300 no Zé das Tintas", {
      nome: "lancar_compra",
      args: { fornecedor: "Zé das Tintas", itens: [{ descricao: "Balde de tinta", quantidade: 3, valor_total: 300 }] },
    });
    assert.deepEqual(r.falhas, []);
    assert.equal((await compraDe(d.empresaId)).origem, "manual");
    await dizer(d.chatId, "concluir, já paguei", { nome: "concluir_compra", args: { ja_pago: true } });
    const sim = await dizer(d.chatId, "sim");
    assert.match(sim.resposta, /Lançada como paga/);
    const contas = await prisma.contaFinanceira.findMany({ where: { empresaId: d.empresaId } });
    assert.deepEqual(contas.map((x) => [x.status, deCentavos(x.valorCentavos)]), [["baixada", 300]]);
  });

  await executar("6. vencimento escolhido numa parcela só é respeitado", async () => {
    const d = await criarConta();
    await dizer(d.chatId, "comprei areia, vence dia 15", { nome: "lancar_compra", args: { fornecedor: "Areal", itens: [{ descricao: "Areia", quantidade: 1, valor_unitario: 150 }], primeiro_vencimento: "2027-03-15" } });
    await dizer(d.chatId, "concluir", { nome: "concluir_compra", args: {} });
    await dizer(d.chatId, "sim");
    const conta = await prisma.contaFinanceira.findFirstOrThrow({ where: { empresaId: d.empresaId } });
    assert.equal(conta.dataVencimento, "2027-03-15");
    assert.equal(conta.status, "em_aberto");
  });

  await executar("7. se o rascunho muda depois do resumo, o SIM não efetiva; cancelar também pede SIM", async () => {
    const d = await criarConta();
    await dizer(d.chatId, "comprei prego", { nome: "lancar_compra", args: { fornecedor: "Ferragem", itens: [{ descricao: "Prego", quantidade: 1, valor_unitario: 20 }] } });
    await dizer(d.chatId, "concluir", { nome: "concluir_compra", args: {} });
    await prisma.compraItem.updateMany({ where: { compra: { empresaId: d.empresaId } }, data: { quantidade: 5 } });
    const sim = await dizer(d.chatId, "sim");
    assert.match(sim.resposta, /mudou depois do resumo/);
    assert.equal((await compraDe(d.empresaId)).status, "rascunho");
    await dizer(d.chatId, "cancela essa compra", { nome: "cancelar_compra", args: {} });
    await dizer(d.chatId, "sim");
    assert.equal((await compraDe(d.empresaId)).status, "cancelada");
  });

  await teste("8. quem não tem o módulo de captura não lança compra nem por XML", async () => {
    const d = await criarConta({ papel: "membro", modulos: ["contas_pagar"] });
    assert.equal(await processarFotoRecebida(arquivo(d.chatId), deps(XML)), "sem_acesso");
    const r = await dizer(d.chatId, "lança uma compra", { nome: "lancar_compra", args: { fornecedor: "X", itens: [{ descricao: "Y", quantidade: 1, valor_unitario: 1 }] } });
    assert.match(r.falhas[0]!, /não disponível/);
    assert.equal(await prisma.compra.count({ where: { empresaId: d.empresaId } }), 0);
  });
  const obra = (empresaId: string, nome: string) => prisma.obra.create({ data: { empresaId, nome, cliente: "Cliente", status: "em_andamento", dataInicio: "2026-11-01", criadoEm: iso(), atualizadoEm: iso() } });
  const contasDe = (empresaId: string) => prisma.contaFinanceira.findMany({ where: { empresaId }, include: { rateios: { orderBy: { valorCentavos: "desc" } } }, orderBy: [{ dataVencimento: "asc" }, { criadoEm: "asc" }] });
  const confirmar = async (chatId: string, fala: string, nome: string, args: unknown) => {
    const r = await dizer(chatId, fala, { nome, args });
    assert.deepEqual(r.falhas, []);
    assert.match(r.resposta, /\*SIM\*/);
    return { resumo: r.resposta, ...(await dizer(chatId, "sim")) };
  };

  await teste("9. despesa parcelada e dividida entre dois projetos: cada parcela leva a mesma proporção", async () => {
    const d = await criarConta();
    const barra = await obra(d.empresaId, "Barra");
    await obra(d.empresaId, "Centro");
    const r = await confirmar(d.chatId, "aluguel de andaime 600 em 3x, 400 Barra e 200 Centro", "lancar_conta", {
      tipo: "pagar", valor: 600, favorecido: "Andaimes", descricao: "Andaime", vencimento: "2027-01-10", parcelas: 3, divisao: [{ projeto: "Barra", valor: 400 }, { projeto: "Centro", valor: 200 }],
    });
    assert.match(r.resumo, /3 parcelas/);
    assert.doesNotMatch(r.resposta, /http/);
    const contas = await contasDe(d.empresaId);
    assert.deepEqual(contas.map((c) => c.dataVencimento), ["2027-01-10", "2027-02-10", "2027-03-10"]);
    assert.ok(contas.every((c) => c.obraId === barra.id && deCentavos(c.valorCentavos) === 200));
    assert.deepEqual(contas[0]!.rateios.map((x) => deCentavos(x.valorCentavos)), [133.33, 66.67]);
    assert.equal(new Set(contas.map((c) => c.parcelamentoId)).size, 1);
  });

  await teste("9b. despesa dividida paga em PIX (baixa automática) continua dividida e sai como paga", async () => {
    const d = await criarConta();
    await obra(d.empresaId, "Barra");
    await obra(d.empresaId, "Centro");
    await confirmar(d.chatId, "gasolina 80 no pix, metade cada", "lancar_conta", {
      tipo: "pagar", valor: 80, favorecido: "Posto", descricao: "Gasolina", ja_pago: true, forma_pagamento: "pix", divisao: [{ projeto: "Barra" }, { projeto: "Centro" }],
    });
    const [conta] = await contasDe(d.empresaId);
    assert.equal(conta!.status, "baixada");
    assert.equal(conta!.formaPagamento, "pix");
    assert.deepEqual(conta!.rateios.map((x) => deCentavos(x.valorCentavos)), [40, 40]);
  });

  await teste("10. divisão que não fecha o total vira pergunta; sem valores divide por igual", async () => {
    const d = await criarConta();
    await obra(d.empresaId, "Barra");
    await obra(d.empresaId, "Centro");
    const base = { tipo: "pagar", valor: 101, favorecido: "Frete", descricao: "Frete", vencimento: "2027-01-10" };
    const errado = await dizer(d.chatId, "frete", { nome: "lancar_conta", args: { ...base, divisao: [{ projeto: "Barra", valor: 50 }, { projeto: "Centro", valor: 40 }] } });
    assert.match(errado.falhas[0]!, /somar/);
    await confirmar(d.chatId, "meio a meio", "lancar_conta", { ...base, divisao: [{ projeto: "Barra" }, { projeto: "Centro" }] });
    assert.deepEqual((await contasDe(d.empresaId))[0]!.rateios.map((x) => deCentavos(x.valorCentavos)), [50.5, 50.5]);
  });

  await teste("11. pagamento parcial com juros, restante com novo vencimento, e desfazer a baixa", async () => {
    const d = await criarConta();
    await confirmar(d.chatId, "internet 100 dia 10", "lancar_conta", { tipo: "pagar", valor: 100, favorecido: "Vivo", descricao: "Internet", vencimento: "2027-01-10", despesa_geral: true });
    const ref = (await contasDe(d.empresaId))[0]!.id.slice(0, 8);
    const demais = await dizer(d.chatId, "paguei 200", { nome: "dar_baixa", args: { ref, valor_pago: 200 } });
    assert.match(demais.falhas[0]!, /passou/);
    const r = await confirmar(d.chatId, "paguei 40, teve 2 de juros, o resto vence dia 20", "dar_baixa", { ref, valor_pago: 40, juros: 2, vencimento_do_restante: "2027-01-20" });
    assert.match(r.resposta, /60,00 em aberto/);
    const contas = await contasDe(d.empresaId);
    const aberta = contas.find((c) => c.status === "em_aberto")!;
    const paga = contas.find((c) => c.status === "baixada")!;
    assert.deepEqual([deCentavos(aberta.valorCentavos), aberta.dataVencimento, deCentavos(paga.valorCentavos)], [60, "2027-01-20", 42]);
    await confirmar(d.chatId, "lancei errado, volta", "desfazer_baixa", { ref: paga.id.slice(0, 8), motivo: "lançado errado" });
    assert.equal((await contasDe(d.empresaId)).filter((c) => c.status === "em_aberto").length, 2);
  });

  await teste("12. alterar: dividir depois, mudar o valor mantendo a proporção e voltar a um projeto só", async () => {
    const d = await criarConta();
    await obra(d.empresaId, "Barra");
    const centro = await obra(d.empresaId, "Centro");
    await confirmar(d.chatId, "tinta 90", "lancar_conta", { tipo: "pagar", valor: 90, favorecido: "Tintas", descricao: "Tinta", vencimento: "2027-01-10", despesa_geral: true });
    const ref = (await contasDe(d.empresaId))[0]!.id.slice(0, 8);
    await confirmar(d.chatId, "60 Barra 30 Centro", "alterar_conta", { ref, divisao: [{ projeto: "Barra", valor: 60 }, { projeto: "Centro", valor: 30 }] });
    await confirmar(d.chatId, "na verdade foi 120", "alterar_conta", { ref, valor: 120, categoria: "fretes" });
    let [conta] = await contasDe(d.empresaId);
    assert.deepEqual([deCentavos(conta!.valorCentavos), conta!.categoria, ...conta!.rateios.map((x) => deCentavos(x.valorCentavos))], [120, "fretes", 80, 40]);
    await confirmar(d.chatId, "tudo no Centro", "alterar_conta", { ref, projeto: "Centro" });
    [conta] = await contasDe(d.empresaId);
    assert.equal(conta!.obraId, centro.id);
    assert.equal(conta!.rateios.length, 0);
  });

  await teste("13. despesa sem projeto: pergunta se é de algum projeto; fixa (aluguel) não pergunta; geral ou projeto dito segue", async () => {
    const d = await criarConta();
    await obra(d.empresaId, "Barra");
    const sem = await dizer(d.chatId, "gasolina 180", { nome: "lancar_conta", args: { tipo: "pagar", valor: 180, favorecido: "Posto", descricao: "Gasolina", ja_pago: true, categoria: "custo_transporte" } });
    assert.match(sem.falhas[0]!, /Projetos: Barra/);
    await confirmar(d.chatId, "é geral", "lancar_conta", { tipo: "pagar", valor: 180, favorecido: "Posto", descricao: "Gasolina", ja_pago: true, categoria: "custo_transporte", despesa_geral: true });
    const comProjeto = await confirmar(d.chatId, "gasolina 90 da Barra", "lancar_conta", { tipo: "pagar", valor: 90, favorecido: "Posto", descricao: "Gasolina", ja_pago: true, categoria: "custo_transporte", projeto: "Barra" });
    assert.match(comProjeto.resumo, /Projeto: Barra/);
    await confirmar(d.chatId, "aluguel 3000 dia 10", "lancar_conta", { tipo: "pagar", valor: 3000, favorecido: "Imobiliária", descricao: "Aluguel", vencimento: "2027-01-10", categoria: "aluguel" });
    assert.equal((await contasDe(d.empresaId)).length, 3);
    const sc = await confirmar(d.chatId, "50 pro João, geral", "lancar_conta", { tipo: "pagar", valor: 50, favorecido: "João", descricao: "Diversos", ja_pago: true, despesa_geral: true });
    assert.match(sc.resumo, /Categoria: Outros custos/);
    await confirmar(d.chatId, "material 900 em 3x, só despesa", "lancar_conta", { tipo: "pagar", valor: 900, favorecido: "Material", descricao: "Material", categoria: "custo_produtos", parcelas: 3, vencimento: "2027-01-10", forma_pagamento: "cartao_credito", projeto: "Barra" });
    const contas = await contasDe(d.empresaId);
    assert.ok(contas.every((x) => x.categoria), "toda conta lançada pela conversa tem categoria");
    assert.equal(contas.filter((x) => x.categoria === "custo_produtos" && x.obraId).length, 3);
  });
  await teste("14. 'cimento' com vários cadastrados: mostra as opções em letras, não conclui sem escolher, e nunca escolhe sozinho", async () => {
    const d = await criarConta();
    const t = { empresaId: d.empresaId, criadoEm: iso(), atualizadoEm: iso() };
    await prisma.produto.createMany({ data: [{ ...t, nome: "Cimento CP-II 50kg", marca: "Votoran" }, { ...t, nome: "Cimento CP-II 25kg", marca: "Votoran" }, { ...t, nome: "Cimento CP-III 50kg", marca: "Mauá" }, { ...t, nome: "Cimento velho", ativo: false }] });
    const r = await dizer(d.chatId, "20 sacos de cimento por 900 em 3x no cartão", { nome: "lancar_compra", args: { fornecedor: "Puma", parcelas: 3, forma_pagamento: "cartao_credito", itens: [{ descricao: "Saco de cimento", quantidade: 20, valor_total: 900 }] } });
    assert.match(r.resposta, /Qual produto é[\s\S]*a\) Cimento CP-II 25kg · Votoran\n\s*b\) Cimento CP-II 50kg · Votoran\n\s*c\) Cimento CP-III 50kg · Mauá\n\s*d\) Cadastrar produto novo/);
    assert.ok(!r.resposta.includes("velho"), "produto desativado não aparece");
    assert.match(r.resposta, /não disse o vencimento/);
    assert.ok(!r.resposta.includes("CONCLUIR"), "primeiro escolhe o produto");
    const cedo = await dizer(d.chatId, "concluir", { nome: "concluir_compra", args: {} });
    assert.match(cedo.resposta, /falta dizer qual é o produto/);
    assert.equal(await prisma.acaoAssistente.count({ where: { empresaId: d.empresaId, status: "aguardando_confirmacao" } }), 0);
    // Meia escolha ainda é ambígua: volta a lista.
    assert.match((await dizer(d.chatId, "cp-ii", { nome: "ajustar_compra", args: { itens: [{ item: 1, produto: "cimento cp-ii" }] } })).falhas[0]!, /a\) Cimento CP-II 25kg[\s\S]*b\) Cimento CP-II 50kg/);
    const certo = await dizer(d.chatId, "b", { nome: "ajustar_compra", args: { itens: [{ item: 1, produto: "Cimento CP-II 50kg · Votoran" }] } });
    assert.match(certo.resposta, /→ Cimento CP-II 50kg/);
    assert.match((await dizer(d.chatId, "concluir", { nome: "concluir_compra", args: {} })).resposta, /\*SIM\*/);
    await dizer(d.chatId, "sim");
    assert.equal(await prisma.produto.count({ where: { empresaId: d.empresaId } }), 4, "nenhum produto repetido foi criado");
    // Comprar de novo do mesmo fornecedor pergunta outra vez: pode ser outro tipo.
    assert.match((await dizer(d.chatId, "mais cimento", { nome: "lancar_compra", args: { fornecedor: "Puma", itens: [{ descricao: "Saco de cimento", quantidade: 1, valor_total: 45 }] } })).resposta, /Qual produto é/);
    // Todos novos, dito pela pessoa.
    await dizer(d.chatId, "outra", { nome: "lancar_compra", args: { fornecedor: "Leroy", itens: [{ descricao: "Cimento branco 1kg", quantidade: 1, valor_total: 10 }] } });
    assert.match((await dizer(d.chatId, "cadastra como novo", { nome: "concluir_compra", args: { cadastrar_novos: true } })).resposta, /1 produto\(s\) novo\(s\)/);
    // Projeto encerrado: diz isso e oferece reativar.
    await prisma.obra.create({ data: { ...t, nome: "Casa do Zé", cliente: "Zé", status: "concluida", dataInicio: "2026-01-01" } });
    assert.match((await dizer(d.chatId, "x", { nome: "lancar_compra", args: { fornecedor: "Leroy", projeto: "casa do zé", itens: [{ descricao: "Prego", quantidade: 1, valor_total: 10 }] } })).falhas[0]!, /ENCERRADO[\s\S]*reativar/);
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
