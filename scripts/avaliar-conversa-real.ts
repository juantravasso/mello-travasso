import { createHash, randomBytes } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import { obterModeloAssistente } from "../src/services/ai/assistente.server";
import { conversarComAssistente } from "../src/services/data/server/assistente/assistenteCore.server";
import { criarConta } from "../src/services/data/server/contasCore.server";
import { gerarCodigoDeVinculo, tratarMensagemRecebida } from "../src/services/data/server/whatsappCore.server";

// Repete, com a IA REAL (custa centavos), as conversas do teste do dono pelo celular. Banco DEMO, WhatsApp falso, uma
// empresa descartável por conversa, todas ao mesmo tempo. Imprime tudo para uma pessoa ler. Apaga só o que criou.
// Rodar com o DATABASE_URL do demo e a ANTHROPIC_API_KEY no ambiente.
const prisma = new PrismaClient();
const marca = `conv-${randomBytes(3).toString("hex")}`;
const iso = () => new Date().toISOString();
const dia = (d: number) => new Date(Date.now() + d * 86_400_000).toLocaleDateString("sv-SE", { timeZone: "America/Sao_Paulo" });

const CONVERSAS: Record<string, string[]> = {
  gasolina: ["paguei 180 de gasolina hoje no pix", "despesa geral", "sim"],
  material: ["comprei material de 900 em 3x no cartão pra casa do zé", "só como despesa", "dia 10 do mês que vem", "sim"],
  materialLista: ["comprei material de 900 em 3x no cartão pra casa do zé", "vou dizer os materiais", "na Puma, 20 sacos de cimento", "b", "a primeira dia 10", "concluir", "sim"],
  variosItens: ["comprei na Leroy 10 sacos de cimento por 450, 3 latas de tinta por 780 e 2 vergalhão 10mm por 120, à vista no pix", "1c, 2a", "pode concluir", "sim"],
  cadastrarNovo: ["comprei 5 sacos de cimento branco por 100 na Leroy pro estoque", "cadastrar novo", "Cimento Branco Estrutural 1kg Votoran"],
  consulta: ["quanto tenho de cimento?", "tira 2 cimentos do estoque", "o de 25"],
  encerrado: ["comprei 3 tijolos por 9 reais na Leroy pra Obra Antiga"],
  pagueiSolto: ["paguei 50"],
  corrigeValor: ["dá baixa na conta do aluguel", "não, corrija o valor para 3400", "sim"],
  unificar: ["quanto tenho de cimento?", "unifique esse cadastro", "sim"],
  orcamento: ["faz um orçamento de pintura pra Maria, mão de obra 3000", "dá 200 de desconto", "sim", "me envie o pdf do orçamento"],
};

async function conversa(n: number, nome: string, falas: string[]): Promise<{ ids: { empresaId: string; usuarioId: string }; texto: string }> {
  const t = { criadoEm: iso(), atualizadoEm: iso() };
  const e = await prisma.empresa.create({ data: { documento: `${marca}-${n}`, razaoSocial: `${marca} ${n}`, tipoPessoa: "pj", plano: "ativo", aceiteTermosVersao: "t", aceiteTermosEm: iso(), primeiraPublicacaoEm: iso(), ...t } });
  const u = await prisma.usuario.create({ data: { empresaId: e.id, nome: "Rita Dona", email: `${marca}-${n}@teste.local`, senhaHash: "x", papel: "dono", modulos: [], ...t } });
  const ids = { empresaId: e.id, usuarioId: u.id };
  const chatId = `${marca}${n}@c.us`;
  const { codigo } = await gerarCodigoDeVinculo(u.id);
  await tratarMensagemRecebida({ chatId, texto: `VINCULAR ${codigo}`, numero: null, mensagemId: null, midia: null });
  const obra = (nomeObra: string, ehDeposito = false) => prisma.obra.create({ data: { empresaId: e.id, nome: nomeObra, cliente: ehDeposito ? "" : "José", ehDeposito, status: "em_andamento", dataInicio: "2026-11-01", ...t } });
  const [dep, ze] = [await obra("Depósito", true), await obra("Casa do Zé"), await obra("Reforma Apto 302")];
  await prisma.obra.create({ data: { empresaId: e.id, nome: "Obra Antiga", cliente: "Ana", status: "concluida", dataInicio: "2026-01-01", ...t } });
  await prisma.cliente.create({ data: { empresaId: e.id, codigo: 1, dataCadastro: "2026-12-01", nomeFantasia: "Maria Souza", razaoSocial: "Maria Souza", tipoPessoa: "pf", documento: "52998224725", ...t } });
  for (const [nomeProduto, unidade, q] of [["Cimento CP-II 50kg", "saco", 30], ["Saco de cimento", null, 20], ["Areia média", "m3", 5], ["Cimento CP-II 25kg", "saco", 8], ["Cimento CP-III 50kg", "saco", 12], ["Tinta acrílica 18L", "lata", 2], ["Tinta esmalte 3,6L", "lata", 4]] as const) {
    if (nomeProduto === "Saco de cimento" && nome !== "unificar") continue;
    if (nome === "unificar" && /25kg|CP-III/.test(nomeProduto)) continue;
    const p = await prisma.produto.create({ data: { empresaId: e.id, nome: nomeProduto, unidade, custoMedio: 40, ...t } });
    await prisma.saldoEstoque.create({ data: { empresaId: e.id, produtoId: p.id, obraId: dep.id, quantidade: q, atualizadoEm: iso() } });
  }
  const ctx = { empresaId: e.id, nome: "Prep", papel: "dono" as const, modulos: [] };
  const base = { tipo: "pagar" as const, dataLancamento: dia(0), comprovanteUrl: "", origemNotaFiscal: false, precisaCompletarCadastro: false, obraId: ze.id };
  await criarConta(ctx, { ...base, valor: 480, dataVencimento: dia(3), favorecidoOuCliente: "Light", descricao: "Conta de energia" });
  await criarConta(ctx, { ...base, valor: 3500, dataVencimento: dia(10), favorecidoOuCliente: "Imobiliária Lar", descricao: "Aluguel", categoria: "aluguel" });

  const linhas = [`\n################ ${nome}`];
  const modelo = obterModeloAssistente();
  for (const fala of falas) {
    const enviadas: string[] = [];
    const d = await conversarComAssistente(
      { chatId, texto: fala, numero: null, mensagemId: `${marca}-${randomBytes(4).toString("hex")}`, midia: null },
      { modelo, enviar: async (_c, x) => void enviadas.push(x), enviarArquivo: async (_c, a) => void enviadas.push(`[ARQUIVO ${a.nome}, ${Math.round((a.base64.length * 3) / 4)} bytes]`) },
    );
    linhas.push(`\n>>> ${fala}\n[${d}] ${enviadas.join("\n---\n")}`);
  }
  const acoes = await prisma.acaoAssistente.findMany({ where: { empresaId: e.id }, orderBy: { criadoEm: "asc" } });
  linhas.push(`\nferramentas: ${acoes.map((a) => `${a.ferramenta}:${a.status}`).join(", ")}`);
  return { ids, texto: linhas.join("\n") };
}

async function limpar() {
  const empresas = await prisma.empresa.findMany({ where: { documento: { startsWith: marca } }, select: { id: true, usuarios: { select: { id: true } } } });
  const empresaId = { in: empresas.map((e) => e.id) };
  const usuarios = empresas.flatMap((e) => e.usuarios.map((u) => u.id));
  const w = { where: { empresaId } };
  await prisma.acaoAssistente.deleteMany(w);
  await prisma.conversaWhatsapp.deleteMany(w);
  await prisma.pendenciaWhatsapp.deleteMany(w);
  await prisma.eventoProduto.deleteMany(w);
  await prisma.vinculoProduto.deleteMany(w);
  await prisma.orcamento.deleteMany(w);
  await prisma.cliente.deleteMany(w);
  await prisma.movimentoEstoque.deleteMany(w);
  await prisma.saldoEstoque.deleteMany(w);
  await prisma.itemProduto.deleteMany({ where: { produto: { empresaId } } });
  await prisma.compraItem.deleteMany({ where: { compra: { empresaId } } });
  await prisma.compra.deleteMany(w);
  await prisma.rateioConta.deleteMany({ where: { contaFinanceira: { empresaId } } });
  await prisma.contaFinanceira.deleteMany(w);
  await prisma.produto.deleteMany(w);
  await prisma.fornecedor.deleteMany(w);
  await prisma.obra.deleteMany(w);
  await prisma.vinculoWhatsapp.deleteMany({ where: { usuarioId: { in: usuarios } } });
  await prisma.usuario.deleteMany(w);
  await prisma.empresa.deleteMany({ where: { id: empresaId } });
  const chaves = [...usuarios.map((u) => `assistente:u:${u}`), ...empresas.map((e) => `assistente:e:${e.id}`)].map((k) => createHash("sha256").update(k).digest("hex"));
  await prisma.limiteTaxa.deleteMany({ where: { chave: { in: chaves } } });
}

async function main() {
  const so = process.argv[2]?.split(",");
  const escolhidas = Object.entries(CONVERSAS).filter(([nome]) => !so || so.includes(nome));
  const r = await Promise.allSettled(escolhidas.map(([nome, falas], i) => conversa(i + 1, nome, falas)));
  for (const x of r) console.log(x.status === "fulfilled" ? x.value.texto : `FALHOU: ${x.reason}`);
}
main()
  .finally(limpar)
  .finally(() => prisma.$disconnect());
