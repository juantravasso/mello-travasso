import { createHash, randomBytes } from "node:crypto";
import assert from "node:assert/strict";
import { PrismaClient } from "@prisma/client";
import type Anthropic from "@anthropic-ai/sdk";
import type { MensagemRecebida } from "../src/lib/whatsapp/vinculo";
import { conversarComAssistente } from "../src/services/data/server/assistente/assistenteCore.server";
import type { ModeloAssistente } from "../src/services/ai/assistente.server";
import { gerarCodigoDeVinculo, tratarMensagemRecebida } from "../src/services/data/server/whatsappCore.server";
import { deCentavos } from "../src/lib/centavos";

// Fase 6: conta bancária, lançamento direto no banco e edição de projeto, cliente, fornecedor, produto, funcionário e orçamento pelo WhatsApp, tudo com SIM. IA e WhatsApp FALSOS; banco DEMO, descartável; apaga só o que criou.

const prisma = new PrismaClient();
const marca = `wed-${randomBytes(3).toString("hex")}`;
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
  await teste("1. conta bancária: só o dono cadastra; nome repetido e data futura viram pergunta; grava com SIM", async () => {
    const c = await criarConta();
    const membro = await criarConta({ papel: "membro", modulos: ["bancos"] });
    assert.match((await dizer(membro.chatId, "x", { nome: "cadastrar_conta_bancaria", args: { nome: "Itaú" } })).falhas[0]!, /Só o dono/);
    assert.match((await dizer(c.chatId, "x", { nome: "cadastrar_conta_bancaria", args: { nome: "Itaú", data: "2099-01-01" } })).falhas[0]!, /futuro/);
    const r = await confirmar(c.chatId, "cria a conta Itaú com 1500", "cadastrar_conta_bancaria", { nome: "Itaú", tipo: "banco", saldoInicial: 1500, banco: "Itaú" });
    assert.match(r.resumo, /Saldo inicial: R\$\s?1\.500,00/);
    const conta = await prisma.contaBancaria.findFirstOrThrow({ where: { empresaId: c.empresaId } });
    assert.deepEqual([conta.nome, conta.tipo, deCentavos(conta.saldoInicialCentavos)], ["Itaú", "banco", 1500]);
    assert.match((await dizer(c.chatId, "x", { nome: "cadastrar_conta_bancaria", args: { nome: "itaú" } })).falhas[0]!, /Já existe/);
  });

  await teste("2. saída e entrada direto no banco: já nascem baixadas, com projeto; categoria errada e data futura viram pergunta", async () => {
    const c = await criarConta();
    const conta = await prisma.contaBancaria.create({ data: { empresaId: c.empresaId, nome: "Itaú", tipo: "banco", saldoInicialCentavos: 100000, dataSaldoInicial: "2026-01-01", criadoEm: iso() } });
    await prisma.obra.create({ data: { empresaId: c.empresaId, nome: "Casa do Zé", cliente: "Zé", status: "em_andamento", dataInicio: "2026-01-01", criadoEm: iso(), atualizadoEm: iso() } });
    assert.match((await dizer(c.chatId, "x", { nome: "lancar_no_banco", args: { tipo: "saida", conta: "itaú", valor: 10, descricao: "Tarifa", categoria: "obras" } })).falhas[0]!, /não vale para saida/);
    assert.match((await dizer(c.chatId, "x", { nome: "lancar_no_banco", args: { tipo: "saida", conta: "itaú", valor: 10, descricao: "Tarifa", categoria: "tarifas_bancarias", data: "2099-01-01" } })).falhas[0]!, /futuro/);
    const s = await confirmar(c.chatId, "tarifa de 35 no itaú", "lancar_no_banco", { tipo: "saida", conta: "itaú", valor: 35, descricao: "Tarifa mensal", categoria: "tarifas_bancarias", projeto: "casa do zé" });
    assert.match(s.resumo, /Projeto: Casa do Zé/);
    await confirmar(c.chatId, "entrou 200 de rendimento", "lancar_no_banco", { tipo: "entrada", conta: "itaú", valor: 200, descricao: "Rendimento", categoria: "servicos" });
    const lanc = await prisma.contaFinanceira.findMany({ where: { empresaId: c.empresaId, contaBancariaId: conta.id }, orderBy: { valorCentavos: "asc" } });
    assert.deepEqual(lanc.map((l) => [l.tipo, deCentavos(l.valorCentavos), l.status, l.movimentoAvulso]), [["pagar", 35, "baixada", true], ["receber", 200, "baixada", true]]);
  });

  await teste("3. projeto: renomear, orçamento previsto, pausar e reativar; encerrado só volta se reativar", async () => {
    const c = await criarConta();
    const obra = await prisma.obra.create({ data: { empresaId: c.empresaId, nome: "Reforma Silva", cliente: "Silva", status: "em_andamento", dataInicio: "2026-01-01", criadoEm: iso(), atualizadoEm: iso() } });
    assert.match((await dizer(c.chatId, "x", { nome: "alterar_projeto", args: { projeto: "reforma" } })).falhas[0]!, /Não entendi o que alterar/);
    const r = await confirmar(c.chatId, "muda o nome pra Reforma Silva 2 e orçamento 50 mil", "alterar_projeto", { projeto: "reforma silva", novoNome: "Reforma Silva 2", orcamento: 50000 });
    assert.match(r.resumo, /Orçamento previsto: R\$\s?50\.000,00/);
    let o = await prisma.obra.findFirstOrThrow({ where: { id: obra.id } });
    assert.deepEqual([o.nome, deCentavos(o.orcamentoPrevistoCentavos!)], ["Reforma Silva 2", 50000]);
    await confirmar(c.chatId, "pausa", "alterar_projeto", { projeto: "reforma silva 2", status: "pausada" });
    assert.equal((await prisma.obra.findFirstOrThrow({ where: { id: obra.id } })).status, "pausada");
    await prisma.obra.update({ where: { id: obra.id }, data: { status: "concluida", dataFim: "2026-06-01" } });
    assert.match((await dizer(c.chatId, "x", { nome: "alterar_projeto", args: { projeto: "reforma silva 2", cliente: "Outro" } })).falhas[0]!, /encerrado/);
    await confirmar(c.chatId, "reativa", "alterar_projeto", { projeto: "reforma silva 2", status: "em_andamento" });
    o = await prisma.obra.findFirstOrThrow({ where: { id: obra.id } });
    assert.deepEqual([o.status, o.dataFim], ["em_andamento", null]);
  });

  await teste("4. cliente e fornecedor: altera só o que foi dito e mantém o resto; desativar fornecedor", async () => {
    const c = await criarConta();
    await confirmar(c.chatId, "cadastra Maria", "cadastrar_cliente", { documento: "529.982.247-25", nome: "Maria Souza", cidade: "Niterói", estado: "RJ" });
    await confirmar(c.chatId, "cadastra fornecedor", "cadastrar_fornecedor", { nome: "Ferragem Central", email: "ferragem@teste.com" });
    assert.match((await dizer(c.chatId, "x", { nome: "alterar_cliente", args: { cliente: "pedro", telefone: "21999990000" } })).falhas[0]!, /Não há cliente/);
    await confirmar(c.chatId, "telefone da Maria", "alterar_cliente", { cliente: "maria", telefone: "21999990000", email: "maria@teste.com" });
    const cli = await prisma.cliente.findFirstOrThrow({ where: { empresaId: c.empresaId } });
    assert.deepEqual([cli.telefone, cli.email, cli.cidade, cli.razaoSocial], ["21999990000", "maria@teste.com", "Niterói", "Maria Souza"]);
    await confirmar(c.chatId, "telefone da ferragem e desativa", "alterar_fornecedor", { fornecedor: "ferragem", telefone: "2133334444", ativo: false });
    const f = await prisma.fornecedor.findFirstOrThrow({ where: { empresaId: c.empresaId } });
    assert.deepEqual([f.telefone, f.ativo, f.email, f.nome], ["2133334444", false, "ferragem@teste.com", "Ferragem Central"]);
    assert.match((await dizer(c.chatId, "x", { nome: "alterar_fornecedor", args: { fornecedor: "xyz", telefone: "1" } })).falhas[0]!, /Não achei/);
  });

  await teste("5. produto: cadastrar, repetido vira aviso, alterar preço e desativar mantendo o resto", async () => {
    const c = await criarConta();
    const r = await confirmar(c.chatId, "cadastra cimento a 38", "cadastrar_produto", { nome: "Cimento CP-II 50kg", unidade: "saco", precoVenda: 38, estoqueMinimo: 10 });
    assert.match(r.resumo, /Preço de venda: R\$\s?38,00/);
    assert.match((await dizer(c.chatId, "x", { nome: "cadastrar_produto", args: { nome: "cimento cp-ii 50kg" } })).falhas[0]!, /Já existe/);
    await confirmar(c.chatId, "cimento agora 42", "alterar_produto", { produto: "cimento", precoVenda: 42 });
    let p = await prisma.produto.findFirstOrThrow({ where: { empresaId: c.empresaId } });
    assert.deepEqual([Number(p.precoVendaCentavos), p.unidade, p.estoqueMinimo, p.ativo], [4200, "saco", 10, true]);
    await confirmar(c.chatId, "desativa o cimento", "alterar_produto", { produto: "cimento", ativo: false });
    p = await prisma.produto.findFirstOrThrow({ where: { empresaId: c.empresaId } });
    assert.deepEqual([p.ativo, Number(p.precoVendaCentavos)], [false, 4200]);
  });

  await teste("6. funcionário: cadastrar com projeto, alterar salário e inativar; sem acesso ao sistema", async () => {
    const c = await criarConta();
    await prisma.obra.create({ data: { empresaId: c.empresaId, nome: "Casa do Zé", cliente: "Zé", status: "em_andamento", dataInicio: "2026-01-01", criadoEm: iso(), atualizadoEm: iso() } });
    const r = await confirmar(c.chatId, "cadastra o Paulo pedreiro 2500 na casa do zé", "cadastrar_funcionario", { nome: "Paulo Lima", cargo: "Pedreiro", salario: 2500, projeto: "casa do zé" });
    assert.match(r.resumo, /dono cria pelo site/);
    let f = await prisma.funcionario.findFirstOrThrow({ where: { empresaId: c.empresaId } });
    assert.deepEqual([f.nome, f.cargo, Number(f.salarioCentavos), f.status, f.obraId !== null], ["Paulo Lima", "Pedreiro", 250000, "ativo", true]);
    assert.equal(await prisma.usuario.count({ where: { empresaId: c.empresaId } }), 1);
    await confirmar(c.chatId, "aumenta o Paulo pra 2800", "alterar_funcionario", { funcionario: "paulo", salario: 2800 });
    await confirmar(c.chatId, "o Paulo saiu", "alterar_funcionario", { funcionario: "paulo", ativo: false });
    f = await prisma.funcionario.findFirstOrThrow({ where: { empresaId: c.empresaId } });
    assert.deepEqual([Number(f.salarioCentavos), f.status, f.cargo], [280000, "inativo", "Pedreiro"]);
    assert.match((await dizer(c.chatId, "x", { nome: "alterar_funcionario", args: { funcionario: "zé", cargo: "x" } })).falhas[0]!, /Não achei/);
  });

  await teste("7. orçamento: altera validade, desconto e prazo mantendo os itens; recusado não se altera", async () => {
    const c = await criarConta();
    await confirmar(c.chatId, "cadastra Maria", "cadastrar_cliente", { documento: "529.982.247-25", nome: "Maria Souza" });
    await confirmar(c.chatId, "orça pintura", "criar_orcamento", { cliente: "maria", titulo: "Pintura", itens: [{ descricao: "Mão de obra", valor_unitario: 3000 }] });
    assert.match((await dizer(c.chatId, "x", { nome: "alterar_orcamento", args: { orcamento: 9, prazo: "5 dias" } })).falhas[0]!, /Não há orçamento nº 9/);
    const r = await confirmar(c.chatId, "dá 200 de desconto e prazo 5 dias", "alterar_orcamento", { orcamento: 1, desconto: 200, prazo: "5 dias" });
    assert.match(r.resumo, /Desconto: R\$\s?200,00/);
    const orc = await prisma.orcamento.findFirstOrThrow({ where: { empresaId: c.empresaId } });
    assert.deepEqual([deCentavos(orc.totalCentavos), orc.prazo, orc.titulo], [2800, "5 dias", "Pintura"]);
    await confirmar(c.chatId, "ela recusou", "responder_orcamento", { orcamento: 1, status: "recusado", motivo: "Achou caro" });
    assert.match((await dizer(c.chatId, "x", { nome: "alterar_orcamento", args: { orcamento: 1, prazo: "3 dias" } })).falhas[0]!, /não pode mais ser alterado/);
  });

  await teste("8. quem não tem o módulo não usa a ferramenta", async () => {
    const c = await criarConta({ papel: "membro", modulos: ["clientes"] });
    for (const [nome, args] of [["alterar_projeto", { projeto: "x", cliente: "y" }], ["cadastrar_produto", { nome: "Cimento" }], ["lancar_no_banco", { tipo: "saida", conta: "x", valor: 1, descricao: "abc", categoria: "aluguel" }], ["cadastrar_funcionario", { nome: "Paulo" }]] as const) {
      const r = await dizer(c.chatId, "x", { nome, args });
      assert.match(r.falhas[0] ?? "", /não|acesso|permiss/i, nome);
    }
  });

  await teste("unificar produtos: soma saldos, leva histórico e memória, desativa o repetido; unidade diferente e balanço aberto barram", async () => {
    const c = await criarConta();
    const eid = c.empresaId;
    const t = { criadoEm: iso(), atualizadoEm: iso() };
    const dep = await prisma.obra.create({ data: { empresaId: eid, nome: "Depósito", cliente: "", ehDeposito: true, status: "em_andamento", dataInicio: "2026-01-01", ...t } });
    const certo = await prisma.produto.create({ data: { empresaId: eid, nome: "Cimento CP-II 50kg", unidade: "saco", custoMedio: 40, ...t } });
    const rep = await prisma.produto.create({ data: { empresaId: eid, nome: "Saco de cimento", custoMedio: 45, codigoBarras: "7891000100103", ...t } });
    await prisma.saldoEstoque.createMany({ data: [{ empresaId: eid, produtoId: certo.id, obraId: dep.id, quantidade: 30, atualizadoEm: iso() }, { empresaId: eid, produtoId: rep.id, obraId: dep.id, quantidade: 20, atualizadoEm: iso() }] });
    await prisma.vinculoProduto.create({ data: { empresaId: eid, fornecedorChave: "puma", chave: "d:saco de cimento", produtoId: rep.id, atualizadoEm: iso() } });
    const args = { manter: "Cimento CP-II 50kg", repetido: "Saco de cimento" };
    await prisma.balanco.create({ data: { empresaId: eid, numero: 1, depositoId: dep.id, itens: [{ produtoId: rep.id, sistema: 20, contado: 20 }], criadoPorNome: "R", atualizadoPorNome: "R", ...t } });
    assert.match((await confirmar(c.chatId, "unifica", "unificar_produtos", args)).resposta, /balanço nº 1/);
    await prisma.balanco.updateMany({ where: { empresaId: eid }, data: { status: "cancelado" } });
    const r = await confirmar(c.chatId, "unifica", "unificar_produtos", args);
    assert.match(r.resumo, /Saldo depois: 50 saco/);
    assert.match(r.resposta, /com 50 em estoque/);
    const [a, b] = [await prisma.produto.findUniqueOrThrow({ where: { id: certo.id }, include: { saldos: true } }), await prisma.produto.findUniqueOrThrow({ where: { id: rep.id }, include: { saldos: true } })];
    assert.deepEqual([a.saldos[0]!.quantidade, a.custoMedio, a.codigoBarras], [50, 42, "7891000100103"]);
    assert.deepEqual([b.ativo, b.saldos[0]!.quantidade, b.codigoBarras], [false, 0, null]);
    assert.equal((await prisma.vinculoProduto.findFirstOrThrow({ where: { empresaId: eid } })).produtoId, certo.id);
    await prisma.produto.create({ data: { empresaId: eid, nome: "Cimento a granel", unidade: "kg", ...t } });
    assert.match((await confirmar(c.chatId, "unifica", "unificar_produtos", { manter: "Cimento CP-II 50kg", repetido: "Cimento a granel" })).resposta, /unidades são diferentes/);
    await prisma.balanco.deleteMany({ where: { empresaId: eid } });
  });
  await rodarTodos();
}

async function limpar() {
  const ids = (await prisma.empresa.findMany({ where: { razaoSocial: { startsWith: "wed-" } }, select: { id: true } })).map((x) => x.id);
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
    prisma.movimentoEstoque.deleteMany({ where: { empresaId: { in: ids } } }),
    prisma.saldoEstoque.deleteMany({ where: { empresaId: { in: ids } } }),
    prisma.itemProduto.deleteMany({ where: { produto: { empresaId: { in: ids } } } }),
    prisma.compraItem.deleteMany({ where: { compra: { empresaId: { in: ids } } } }),
    prisma.compra.deleteMany({ where: { empresaId: { in: ids } } }),
    prisma.rateioConta.deleteMany({ where: { contaFinanceira: { empresaId: { in: ids } } } }),
    prisma.contaFinanceira.deleteMany({ where: { empresaId: { in: ids } } }),
    prisma.configuracaoFormaPagamento.deleteMany({ where: { empresaId: { in: ids } } }),
    prisma.contaBancaria.deleteMany({ where: { empresaId: { in: ids } } }),
    prisma.produto.deleteMany({ where: { empresaId: { in: ids } } }),
    prisma.fornecedor.deleteMany({ where: { empresaId: { in: ids } } }),
    prisma.funcionario.deleteMany({ where: { empresaId: { in: ids } } }),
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
    const sobraram = await prisma.empresa.count({ where: { razaoSocial: { startsWith: "wed-" } } }).catch(() => -1);
    await prisma.$disconnect();
    resultados.sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR", { numeric: true }));
    for (const r of resultados) console.log(`${r.ok ? "ok    " : "FALHOU"} ${r.nome}${r.erro ? `\n         ${r.erro}` : ""}`);
    const falhas = resultados.filter((r) => !r.ok).length;
    console.log(`\n${resultados.length - falhas}/${resultados.length} cenários passaram. Empresas que sobraram: ${sobraram}.`);
    process.exit(falhas === 0 && sobraram === 0 ? 0 : 1);
  });
