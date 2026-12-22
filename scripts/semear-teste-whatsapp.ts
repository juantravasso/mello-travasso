import { writeFileSync } from "node:fs";
import { PrismaClient } from "@prisma/client";
import { adicionarDias } from "../src/lib/calendario/tempo";
import { hojeISO } from "../src/lib/formatadores";
import { garantirDeposito } from "../src/services/data/server/depositoCore.server";
import { salvarContaBancariaDaEmpresa, lancarMovimentoBancarioDaEmpresa } from "../src/services/data/server/bancosCore.server";
import { criarClienteDaEmpresa } from "../src/services/data/server/clientesCore.server";
import { salvarFornecedorDaEmpresa } from "../src/services/data/server/fornecedoresCore.server";
import { criarProdutoDaEmpresa } from "../src/services/data/server/produtosCore.server";
import { efetivarCompra, salvarCompra } from "../src/services/data/server/comprasCore.server";
import { baixarConta, criarConta } from "../src/services/data/server/contasCore.server";
import { responderOrcamento, salvarOrcamento } from "../src/services/data/server/orcamentosCore.server";

// Dados FICTÍCIOS de ponta a ponta na conta de teste do dono (e-mail em SEMEAR_EMAIL), para o roteiro de teste do WhatsApp
// (docs/whatsapp-roteiro-de-teste.md). Só ACRESCENTA: nada existente é alterado nem apagado. Roda contra o banco de PRODUÇÃO,
// por isso exige --confirmo e recusa qualquer empresa que não seja a do dono abaixo.
//
// Rodar: SEMEAR_EMAIL=<e-mail do dono> node --conditions=react-server --import tsx --env-file=.env.local scripts/semear-teste-whatsapp.ts --confirmo
// Fica registrado o instante de início e os nomes criados em docs/whatsapp-mock-manifesto.json (para limpar depois, com autorização).

const EMAIL_DONO = process.env.SEMEAR_EMAIL ?? "";
const prisma = new PrismaClient();
const inicio = new Date().toISOString();
const hoje = hojeISO();
const dia = (n: number) => adicionarDias(hoje, n);
const criados: Record<string, string[]> = {};
const anota = (tipo: string, nome: string) => void (criados[tipo] ??= []).push(nome);

async function main() {
  if (!EMAIL_DONO) throw new Error("Informe o e-mail do dono em SEMEAR_EMAIL.");
  if (!process.argv.includes("--confirmo")) throw new Error("Rode com --confirmo: isto grava no banco de PRODUÇÃO, na conta de teste do dono.");
  const dono = await prisma.usuario.findFirst({ where: { email: EMAIL_DONO }, select: { id: true, nome: true, papel: true, empresaId: true, empresa: { select: { razaoSocial: true } } } });
  if (!dono || dono.papel !== "dono") throw new Error("Conta de teste não encontrada ou não é dona da empresa. Nada foi gravado.");
  const empresaId = dono.empresaId;
  console.log(`Conta: ${dono.nome} / empresa "${dono.empresa.razaoSocial}"`);
  if (await prisma.cliente.findFirst({ where: { empresaId, documento: "52998224725" } })) throw new Error("Os dados de teste já foram semeados nesta conta. Nada foi gravado.");

  const ctxC = { empresaId, nome: dono.nome };
  const ctxContas = { empresaId, nome: dono.nome, papel: "dono" as const, modulos: [] as never[] };
  const ctxOrc = { empresaId, nome: dono.nome, usuarioId: dono.id };
  const agora = new Date().toISOString();
  const deposito = await garantirDeposito(empresaId);

  // Bancos
  const itau = await salvarContaBancariaDaEmpresa(empresaId, { nome: "Itaú Teste", tipo: "banco", banco: "Itaú", saldoInicial: 15000, dataSaldoInicial: dia(-60), formas: ["pix", "boleto", "transferencia"] });
  const caixa = await salvarContaBancariaDaEmpresa(empresaId, { nome: "Caixa Teste", tipo: "dinheiro", saldoInicial: 500, dataSaldoInicial: dia(-60), formas: ["dinheiro"] });
  anota("contaBancaria", "Itaú Teste (R$ 15.000)");
  anota("contaBancaria", "Caixa Teste (R$ 500)");

  // Clientes e fornecedores
  const maria = await criarClienteDaEmpresa(empresaId, { documento: "529.982.247-25", razaoSocial: "Maria Souza", telefone: "21988050345", cidade: "Duque de Caxias", estado: "RJ" } as never);
  const alfa = await criarClienteDaEmpresa(empresaId, { documento: "11.222.333/0001-81", razaoSocial: "Construtora Alfa Ltda", nomeFantasia: "Construtora Alfa", cidade: "Rio de Janeiro", estado: "RJ" } as never);
  anota("cliente", "Maria Souza");
  anota("cliente", "Construtora Alfa Ltda");
  const silva = await salvarFornecedorDaEmpresa(empresaId, { nome: "Depósito Silva Materiais", telefone: "2133334444", cidade: "Duque de Caxias", estado: "RJ" } as never);
  const tintas = await salvarFornecedorDaEmpresa(empresaId, { nome: "Tintas Rio", telefone: "2122223333", cidade: "Rio de Janeiro", estado: "RJ" } as never);
  anota("fornecedor", "Depósito Silva Materiais");
  anota("fornecedor", "Tintas Rio");

  // Projetos
  const casa = await prisma.obra.create({ data: { empresaId, nome: "Casa do Zé", cliente: "José Almeida", endereco: "Rua das Flores, 120 - Caxias", status: "em_andamento", dataInicio: dia(-30), orcamentoPrevistoCentavos: BigInt(8_000_000), criadoEm: agora, atualizadoEm: agora } });
  const apto = await prisma.obra.create({ data: { empresaId, nome: "Reforma Apto 302", cliente: "Maria Souza", status: "em_andamento", dataInicio: dia(-15), orcamentoPrevistoCentavos: BigInt(3_500_000), criadoEm: agora, atualizadoEm: agora } });
  anota("projeto", "Casa do Zé (orçamento R$ 80.000)");
  anota("projeto", "Reforma Apto 302 (orçamento R$ 35.000)");

  // Produtos
  const mk = (nome: string, unidade: string, precoVenda: number, estoqueMinimo: number) => criarProdutoDaEmpresa(empresaId, { nome, unidade, precoVenda, estoqueMinimo } as never);
  const cimento = await mk("Cimento CP-II 50kg", "saco", 42, 10);
  const areia = await mk("Areia média", "m3", 150, 2);
  const tinta = await mk("Tinta acrílica 18L", "lata", 260, 3);
  const tijolo = await mk("Tijolo 8 furos", "un", 1.6, 200);
  for (const p of [cimento, areia, tinta, tijolo]) anota("produto", p.nome);

  // Compras (entram no estoque; uma parte vai direto para projeto)
  const base = (f: { id: string; nome: string }, numeroNf: string, dataCompra: string, itens: unknown[], parcelas: { valor: number; dataVencimento: string }[]) => ({
    origem: "manual",
    fornecedorId: f.id,
    fornecedorNome: f.nome,
    numeroNf,
    dataEmissao: dataCompra,
    dataCompra,
    obraId: deposito,
    frete: 0,
    seguro: 0,
    outrasDespesas: 0,
    comprovanteUrl: "",
    itens,
    parcelas,
  });
  const item = (p: { id: string; nome: string }, unidade: string, quantidade: number, valorUnitario: number, destinos?: { obraId: string; quantidade: number }[]) => ({
    descricao: p.nome.toUpperCase(),
    unidade,
    quantidade,
    valorUnitario,
    desconto: 0,
    valorTotal: Math.round(quantidade * valorUnitario * 100) / 100,
    obraId: deposito,
    produtoId: p.id,
    ...(destinos ? { destinos } : {}),
  });
  const c1 = await salvarCompra(ctxC, base(silva, "TESTE-1001", dia(-20), [item(cimento, "SC", 40, 36, [{ obraId: casa.id, quantidade: 15 }]), item(areia, "M3", 6, 120)], [{ valor: 1080, dataVencimento: dia(-5) }, { valor: 1080, dataVencimento: dia(10) }]));
  await efetivarCompra(ctxC, c1.id);
  const c2 = await salvarCompra(ctxC, base(tintas, "TESTE-1002", dia(-8), [item(tinta, "LT", 10, 210, [{ obraId: apto.id, quantidade: 10 }]), item(tijolo, "UN", 1000, 1.2)], [{ valor: 3300, dataVencimento: dia(20) }]));
  await efetivarCompra(ctxC, c2.id);
  anota("compra", "TESTE-1001 Depósito Silva: cimento 40 (15 p/ Casa do Zé) + areia 6, R$ 2.160 em 2x (1ª vencida)");
  anota("compra", "TESTE-1002 Tintas Rio: tinta 10 (p/ Apto 302) + tijolo 1000, R$ 3.300, vence em 20 dias");

  // Contas avulsas
  const conta = (campos: Record<string, unknown>) => ({ comprovanteUrl: "", origemNotaFiscal: false, precisaCompletarCadastro: false, dataLancamento: hoje, ...campos }) as never;
  await criarConta(ctxContas, conta({ tipo: "pagar", valor: 3500, dataVencimento: dia(8), favorecidoOuCliente: "Imobiliária Central", descricao: "Aluguel do galpão", categoria: "aluguel" }));
  await criarConta(ctxContas, conta({ tipo: "pagar", valor: 480, dataVencimento: dia(3), favorecidoOuCliente: "Light", descricao: "Conta de energia", categoria: "energia_agua" }));
  await criarConta(ctxContas, conta({ tipo: "pagar", valor: 120, dataVencimento: dia(-2), favorecidoOuCliente: "Vivo Fibra", descricao: "Internet", categoria: "telefone_internet" }));
  await criarConta(ctxContas, conta({ tipo: "pagar", valor: 180, dataLancamento: dia(-3), dataVencimento: dia(-3), favorecidoOuCliente: "Posto Ipiranga", descricao: "Gasolina da van", categoria: "custo_transporte", formaPagamento: "pix" }));
  anota("conta a pagar", "Aluguel 3.500 (vence +8d), Energia 480 (+3d), Internet 120 (atrasada), Gasolina 180 (paga no PIX)");
  const rec1 = await criarConta(ctxContas, conta({ tipo: "receber", obraId: casa.id, valor: 12000, dataVencimento: dia(-3), favorecidoOuCliente: "José Almeida", descricao: "Medição 2 - Casa do Zé", categoria: "obras" }));
  const rec0 = await criarConta(ctxContas, conta({ tipo: "receber", obraId: casa.id, valor: 8000, dataLancamento: dia(-20), dataVencimento: dia(-10), favorecidoOuCliente: "José Almeida", descricao: "Medição 1 - Casa do Zé", categoria: "obras" }));
  await baixarConta(ctxContas, { contaId: rec0.id, dataBaixa: dia(-10), contaBancariaId: itau.id });
  await criarConta(ctxContas, conta({ tipo: "receber", obraId: apto.id, valor: 5000, dataVencimento: dia(5), favorecidoOuCliente: "Maria Souza", descricao: "Entrada - Reforma Apto 302", categoria: "obras" }));
  anota("conta a receber", `Medição 1 Casa do Zé 8.000 (recebida), Medição 2 12.000 (atrasada, id ${rec1.id.slice(0, 8)}), Entrada Apto 302 5.000 (vence +5d)`);

  // Banco direto
  await lancarMovimentoBancarioDaEmpresa(ctxC, { tipo: "saida", contaBancariaId: itau.id, valor: 29, data: dia(-4), descricao: "Tarifa mensal", categoria: "tarifas_bancarias" });
  await lancarMovimentoBancarioDaEmpresa(ctxC, { tipo: "entrada", contaBancariaId: itau.id, valor: 35, data: dia(-2), descricao: "Rendimento da aplicação", categoria: "servicos" });
  anota("banco direto", "Tarifa 29 (saída) e Rendimento 35 (entrada) no Itaú Teste");

  // Orçamento enviado
  const orc = await salvarOrcamento(ctxOrc, {
    clienteId: maria.id,
    data: hoje,
    validadeAte: dia(15),
    titulo: "Pintura do apartamento 302",
    itens: [
      { tipo: "servico", descricao: "Mão de obra de pintura", unidade: "m2", quantidade: 100, valorUnitario: 30 },
      { tipo: "material", produtoId: tinta.id, descricao: "Tinta acrílica 18L", unidade: "lata", quantidade: 3, valorUnitario: 260 },
    ],
    desconto: 100,
  });
  await responderOrcamento(ctxOrc, orc.id, "enviado");
  anota("orçamento", "Pintura do apartamento 302, Maria Souza, R$ 3.680, enviado");
  void alfa;

  // Funcionário (ficha, sem acesso ao sistema)
  await prisma.funcionario.create({ data: { empresaId, nome: "Paulo Lima", cargo: "Pedreiro", telefone: "21977776666", dataAdmissao: dia(-90), obraId: casa.id, salarioCentavos: BigInt(250_000), status: "ativo", criadoEm: agora, atualizadoEm: agora } });
  anota("funcionário", "Paulo Lima, pedreiro, R$ 2.500, na Casa do Zé");

  writeFileSync("docs/whatsapp-mock-manifesto.json", JSON.stringify({ empresaId, email: EMAIL_DONO, inicio, criados, aviso: "Para limpar: apagar os registros da empresa com criadoEm >= inicio que batem com estes nomes, só com autorização." }, null, 2));
  console.log("Pronto. Criados:\n" + Object.entries(criados).map(([k, v]) => `- ${k}: ${v.length}`).join("\n"));
}

main()
  .catch((e) => {
    console.error("ERRO:", e instanceof Error ? e.message : e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
