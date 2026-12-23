import "server-only";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { ACESSO } from "@/lib/auth/modulos";
import { categoriasPagar, categoriasReceber } from "@/lib/categorias";
import { paraCentavosOpcional } from "@/lib/centavos";
import { TIPOS_CONTA_BANCARIA } from "@/lib/erp/bancos";
import { normalizarBusca } from "@/lib/rede/texto";
import type { NovoClienteInput, NovoFornecedorInput, NovoProdutoInput } from "@/types";
import { salvarContaBancariaDaEmpresa, lancarMovimentoBancarioDaEmpresa } from "../bancosCore.server";
import { atualizarClienteDaEmpresa } from "../clientesCore.server";
import { paraFornecedor, salvarFornecedorDaEmpresa } from "../fornecedoresCore.server";
import { atualizarProdutoDaEmpresa, criarProdutoDaEmpresa, unificarProdutosDaEmpresa } from "../produtosCore.server";
import { obterOrcamento, salvarOrcamento, type ContextoOrcamento } from "../orcamentosCore.server";
import { planoDaEmpresa } from "../planoContas.server";
import { paraProduto } from "../estoqueCore.server";
import { ErroDeNegocio } from "../resultado.server";
import { clientePeloNome } from "./cadastros.server";
import { produtoPeloNome, projetoPeloNome } from "./estoque.server";
import { contaBancariaPeloNome, data, ferramenta, PedidoIncompleto, real, type ContextoFerramenta, type Ferramenta } from "./ferramentas.server";

// Lacunas da fase 6: cadastrar conta bancária, lançar direto no banco, e editar projeto, cliente, fornecedor, produto,
// funcionário e orçamento pelo WhatsApp. Tudo grava só com o SIM da pessoa.

const CONFIRMA = "Responda *SIM* para confirmar ou *NÃO* para cancelar.";
const texto = (max: number) => z.string().trim().min(1).max(max).optional();
const dia = (d: string) => d.split("-").reverse().join("/");
const TIPOS_CONTA = TIPOS_CONTA_BANCARIA.map((t) => t.chave) as [string, ...string[]];
const CATEGORIAS = [...categoriasPagar, ...categoriasReceber] as unknown as [string, ...string[]];

function semSomenteLeitura(ctx: ContextoFerramenta) {
  if (ctx.somenteLeitura) throw new PedidoIncompleto("A empresa está em modo somente leitura (o teste acabou): não dá para cadastrar nem alterar. Diga isso ao usuário.");
}

/** Nome do que mudou, para o resumo: só entram os campos que a pessoa informou. */
type Par = [rotulo: string, valor: unknown, formato?: (v: never) => string];
function mudancas(pares: Par[]): string[] {
  return pares.flatMap(([rotulo, valor, fmt]) => (valor === undefined ? [] : [`• ${rotulo}: ${valor === "" ? "(vazio)" : fmt ? (fmt as (v: unknown) => string)(valor) : String(valor)}`]));
}

/** Cópia do objeto sem as chaves que o cadastro não aceita de volta (id, datas, custo calculado). */
function semChaves<T extends object, K extends keyof T>(o: T, chaves: K[]): Omit<T, K> {
  const copia = { ...o };
  for (const k of chaves) delete copia[k];
  return copia;
}

function algumCampo(a: Record<string, unknown>, ignorar: string[]) {
  if (!Object.entries(a).some(([k, v]) => !ignorar.includes(k) && v !== undefined)) throw new PedidoIncompleto("Não entendi o que alterar. Pergunte o que deve mudar.");
}

// ---------------------------------------------------------------------------------------------------------------------
// Banco: cadastrar conta e lançar direto

const dadosConta = z.object({ nome: z.string(), tipo: z.string(), banco: z.string().optional(), saldoInicial: z.number(), dataSaldoInicial: z.string() }).strict();

const cadastrarContaBancaria = ferramenta({
  nome: "cadastrar_conta_bancaria",
  descricao: "PROPÕE cadastrar uma conta bancária, caixa, cofre ou aplicação da empresa, com saldo inicial. Só o dono pode (o saldo inicial muda o caixa). O usuário confirma com SIM.",
  entrada: z
    .object({
      nome: z.string().trim().min(2).max(60),
      tipo: z.enum(TIPOS_CONTA).default("banco").describe("banco, dinheiro (caixa), cofre ou aplicacao"),
      banco: texto(60),
      saldoInicial: z.number().min(-100_000_000).max(100_000_000).default(0),
      data: data.optional().describe("Data do saldo inicial; sem data, hoje"),
    })
    .strict(),
  modulos: ["bancos"],
  async executar(ctx, a) {
    semSomenteLeitura(ctx);
    if (ctx.contas.papel !== "dono") throw new PedidoIncompleto("Só o dono da empresa cadastra conta bancária. Diga isso ao usuário.");
    const quando = a.data ?? ctx.hoje;
    if (quando > ctx.hoje) throw new PedidoIncompleto("A data do saldo inicial não pode ser no futuro. Pergunte a data.");
    const existe = await prisma.contaBancaria.findFirst({ where: { empresaId: ctx.contas.empresaId, nome: { equals: a.nome, mode: "insensitive" } }, select: { id: true } });
    if (existe) throw new PedidoIncompleto(`Já existe uma conta chamada "${a.nome}". Pergunte outro nome.`);
    const rotuloTipo = TIPOS_CONTA_BANCARIA.find((t) => t.chave === a.tipo)?.rotulo ?? a.tipo;
    const resumo = [`Cadastrar conta *${a.nome}*:`, `• Tipo: ${rotuloTipo}`, ...(a.banco ? [`• Banco: ${a.banco}`] : []), `• Saldo inicial: ${real(a.saldoInicial)} em ${dia(quando)}`, "", CONFIRMA];
    return { proposta: { resumo: resumo.join("\n"), dados: { nome: a.nome, tipo: a.tipo, banco: a.banco, saldoInicial: a.saldoInicial, dataSaldoInicial: quando } } };
  },
  async efetivar(ctx, bruto) {
    const d = dadosConta.parse(bruto);
    semSomenteLeitura(ctx);
    if (ctx.contas.papel !== "dono") throw new PedidoIncompleto("Só o dono da empresa cadastra conta bancária.");
    const r = await salvarContaBancariaDaEmpresa(ctx.contas.empresaId, { ...d, formas: [], ativa: true });
    return { texto: `Pronto! Conta *${d.nome}* cadastrada com saldo inicial de ${real(d.saldoInicial)}.`, registroId: r.id };
  },
});

const dadosMovimento = z
  .object({ tipo: z.enum(["entrada", "saida"]), contaBancariaId: z.string().uuid(), valor: z.number().positive(), data: z.string(), descricao: z.string(), pessoa: z.string().optional(), categoria: z.string(), obraId: z.string().uuid().optional() })
  .strict();

const lancarNoBanco = ferramenta({
  nome: "lancar_no_banco",
  descricao:
    "PROPÕE uma entrada ou saída DIRETO numa conta bancária/caixa (já baixada, sem passar por conta a pagar/receber): tarifa, rendimento, retirada, aporte. Para despesa com vencimento use lancar_conta. Precisa de conta, valor, descrição e categoria. O usuário confirma com SIM.",
  entrada: z
    .object({
      tipo: z.enum(["entrada", "saida"]),
      conta: z.string().trim().min(1).max(100).describe("Nome da conta bancária ou caixa"),
      valor: z.number().positive().max(100_000_000),
      descricao: z.string().trim().min(3).max(200),
      categoria: z.enum(CATEGORIAS).describe(`Saída: ${categoriasPagar.join(", ")}. Entrada: ${categoriasReceber.join(", ")}.`),
      pessoa: texto(120).describe("Favorecido (saída) ou cliente (entrada), se disser"),
      projeto: texto(120).describe("Só se for gasto/receita de um projeto"),
      data: data.optional(),
    })
    .strict(),
  modulos: ["bancos"],
  async executar(ctx, a) {
    semSomenteLeitura(ctx);
    const empresaId = ctx.contas.empresaId;
    const lista = a.tipo === "saida" ? categoriasPagar : categoriasReceber;
    if (!(lista as string[]).includes(a.categoria)) throw new PedidoIncompleto(`Categoria ${a.categoria} não vale para ${a.tipo}. Use: ${lista.join(", ")}.`);
    const doPlano = (await planoDaEmpresa(empresaId, a.tipo === "saida" ? "pagar" : "receber")).find((c) => c.chave === a.categoria);
    if (doPlano && !doPlano.ativo) throw new PedidoIncompleto(`A categoria "${doPlano.nome}" está desativada nesta empresa. Pergunte qual usar.`);
    const conta = await contaBancariaPeloNome(empresaId, a.conta);
    const projeto = a.projeto ? await projetoPeloNome(empresaId, a.projeto) : undefined;
    const quando = a.data ?? ctx.hoje;
    if (quando > ctx.hoje) throw new PedidoIncompleto("A data não pode ser no futuro. Pergunte a data.");
    const resumo = [
      `${a.tipo === "saida" ? "Saída" : "Entrada"} direto na conta *${conta.nome}*:`,
      `• Valor: ${real(a.valor)} em ${dia(quando)}`,
      `• ${a.descricao}`,
      `• Categoria: ${doPlano?.nome ?? a.categoria}`,
      ...(a.pessoa ? [`• ${a.tipo === "saida" ? "Favorecido" : "Cliente"}: ${a.pessoa}`] : []),
      ...(projeto ? [`• Projeto: ${projeto.nome}`] : []),
      "Já entra baixado no extrato e no resultado.",
      "",
      CONFIRMA,
    ];
    return { proposta: { resumo: resumo.join("\n"), dados: { tipo: a.tipo, contaBancariaId: conta.id, valor: a.valor, data: quando, descricao: a.descricao, pessoa: a.pessoa, categoria: a.categoria, obraId: projeto?.id } } };
  },
  async efetivar(ctx, bruto) {
    const d = dadosMovimento.parse(bruto);
    semSomenteLeitura(ctx);
    const r = await lancarMovimentoBancarioDaEmpresa({ empresaId: ctx.contas.empresaId, nome: ctx.contas.nome }, d);
    return { texto: `Pronto! ${d.tipo === "saida" ? "Saída" : "Entrada"} de ${real(d.valor)} lançada na conta *${r.conta}*.` };
  },
});

// ---------------------------------------------------------------------------------------------------------------------
// Projeto

async function projetoQualquer(empresaId: string, dito: string) {
  const obras = await prisma.obra.findMany({ where: { empresaId, ehDeposito: false }, select: { id: true, nome: true, status: true }, orderBy: { atualizadoEm: "desc" }, take: 300 });
  const alvo = normalizarBusca(dito);
  const iguais = obras.filter((o) => normalizarBusca(o.nome) === alvo);
  const achadas = iguais.length > 0 ? iguais : obras.filter((o) => normalizarBusca(o.nome).includes(alvo));
  if (achadas.length === 1) return achadas[0]!;
  throw new PedidoIncompleto(`Não achei um único projeto "${dito}". Pergunte qual: ${(achadas.length > 1 ? achadas : obras).slice(0, 10).map((o) => o.nome).join("; ") || "nenhum projeto"}.`);
}

const dadosAlterarProjeto = z
  .object({
    obraId: z.string().uuid(),
    nome: z.string().min(1).max(160).optional(),
    cliente: z.string().min(1).max(160).optional(),
    endereco: z.string().max(300).optional(),
    orcamento: z.number().nonnegative().optional(),
    status: z.enum(["em_andamento", "pausada"]).optional(),
    observacoes: z.string().max(2000).optional(),
  })
  .strict();

const alterarProjeto = ferramenta({
  nome: "alterar_projeto",
  descricao: "PROPÕE alterar um projeto: novo nome, cliente, endereço, orçamento previsto, observações, pausar ou reativar. Para encerrar use encerrar_projeto. O usuário confirma com SIM.",
  entrada: z
    .object({
      projeto: z.string().trim().min(1).max(120),
      novoNome: texto(160),
      cliente: texto(160),
      endereco: texto(300),
      orcamento: z.number().nonnegative().max(1_000_000_000).optional().describe("Orçamento previsto em reais"),
      status: z.enum(["em_andamento", "pausada"]).optional().describe("pausada para pausar; em_andamento para reativar"),
      observacoes: texto(2000),
    })
    .strict(),
  modulos: ACESSO.obrasEscrever,
  async executar(ctx, a) {
    semSomenteLeitura(ctx);
    algumCampo(a, ["projeto"]);
    const obra = await projetoQualquer(ctx.contas.empresaId, a.projeto);
    if (obra.status === "concluida" && a.status !== "em_andamento") throw new PedidoIncompleto(`O projeto "${obra.nome}" está encerrado. Para mexer nele, pergunte se é para reativar.`);
    const resumo = [`Alterar o projeto *${obra.nome}*:`, ...mudancas([["Nome", a.novoNome], ["Cliente", a.cliente], ["Endereço", a.endereco], ["Orçamento previsto", a.orcamento, real as never], ["Situação", a.status === "pausada" ? "pausado" : a.status === "em_andamento" ? "em andamento" : undefined], ["Observações", a.observacoes]]), "", CONFIRMA];
    return { proposta: { resumo: resumo.join("\n"), dados: { obraId: obra.id, nome: a.novoNome, cliente: a.cliente, endereco: a.endereco, orcamento: a.orcamento, status: a.status, observacoes: a.observacoes } } };
  },
  async efetivar(ctx, bruto) {
    const d = dadosAlterarProjeto.parse(bruto);
    semSomenteLeitura(ctx);
    const r = await prisma.obra.updateMany({
      where: { id: d.obraId, empresaId: ctx.contas.empresaId, ehDeposito: false },
      data: {
        ...(d.nome ? { nome: d.nome } : {}),
        ...(d.cliente ? { cliente: d.cliente } : {}),
        ...(d.endereco !== undefined ? { endereco: d.endereco } : {}),
        ...(d.orcamento !== undefined ? { orcamentoPrevistoCentavos: paraCentavosOpcional(d.orcamento) } : {}),
        ...(d.observacoes !== undefined ? { observacoes: d.observacoes } : {}),
        ...(d.status ? { status: d.status, ...(d.status === "em_andamento" ? { dataFim: null } : {}) } : {}),
        atualizadoEm: new Date().toISOString(),
      },
    });
    if (r.count === 0) throw new PedidoIncompleto("Projeto não encontrado.");
    return { texto: "Pronto! Projeto atualizado.", registroId: d.obraId };
  },
});

// ---------------------------------------------------------------------------------------------------------------------
// Cliente e fornecedor

const camposContato = {
  telefone: texto(30),
  email: z.string().trim().email().max(180).optional(),
  contato: texto(120),
  cep: texto(10),
  logradouro: texto(200),
  numero: texto(20),
  complemento: texto(100),
  bairro: texto(100),
  cidade: texto(100),
  estado: z.string().trim().length(2).optional().describe("Sigla do estado"),
  observacao: texto(2000),
};
const ROTULOS_CONTATO: [string, string][] = [["telefone", "Telefone"], ["email", "E-mail"], ["contato", "Contato"], ["cep", "CEP"], ["logradouro", "Rua"], ["numero", "Número"], ["complemento", "Complemento"], ["bairro", "Bairro"], ["cidade", "Cidade"], ["estado", "UF"], ["observacao", "Observação"]];
const soContato = (a: Record<string, unknown>) => Object.fromEntries(ROTULOS_CONTATO.flatMap(([k]) => (a[k] !== undefined ? [[k, a[k]]] : [])));
const linhasContato = (a: Record<string, unknown>) => mudancas(ROTULOS_CONTATO.map(([k, r]): Par => [r, a[k]]));

const alterarCliente = ferramenta({
  nome: "alterar_cliente",
  descricao: "PROPÕE alterar dados de um cliente já cadastrado (telefone, e-mail, endereço, nome fantasia, observação). CPF/CNPJ não muda por aqui. O usuário confirma com SIM.",
  entrada: z.object({ cliente: z.string().trim().min(2).max(120), nomeFantasia: texto(200), ...camposContato }).strict(),
  modulos: ACESSO.clientesAlterar,
  async executar(ctx, a) {
    semSomenteLeitura(ctx);
    algumCampo(a, ["cliente"]);
    const c = await clientePeloNome(ctx.contas.empresaId, a.cliente);
    const resumo = [`Alterar o cliente *${c.nomeFantasia || c.razaoSocial}*:`, ...mudancas([["Nome fantasia", a.nomeFantasia]]), ...linhasContato(a), "", CONFIRMA];
    return { proposta: { resumo: resumo.join("\n"), dados: { clienteId: c.id, ...(a.nomeFantasia !== undefined ? { nomeFantasia: a.nomeFantasia } : {}), ...soContato(a) } } };
  },
  async efetivar(ctx, bruto) {
    const { clienteId, ...campos } = z.object({ clienteId: z.string().uuid() }).passthrough().parse(bruto);
    semSomenteLeitura(ctx);
    const c = await atualizarClienteDaEmpresa(ctx.contas.empresaId, clienteId, campos as Partial<NovoClienteInput>);
    return { texto: `Pronto! Cliente *${c.nomeFantasia || c.razaoSocial}* atualizado.`, registroId: c.id };
  },
});

async function fornecedorPeloNome(empresaId: string, dito: string) {
  const alvo = normalizarBusca(dito);
  const todos = await prisma.fornecedor.findMany({ where: { empresaId }, take: 5000 });
  const iguais = todos.filter((f) => normalizarBusca(f.nome) === alvo || (f.nomeFantasia && normalizarBusca(f.nomeFantasia) === alvo));
  const achados = iguais.length > 0 ? iguais : todos.filter((f) => alvo.split(" ").every((w) => normalizarBusca(`${f.nome} ${f.nomeFantasia ?? ""}`).includes(w)));
  if (achados.length === 1) return achados[0]!;
  throw new PedidoIncompleto(`Não achei um único fornecedor "${dito}". ${achados.length > 1 ? `Pergunte qual: ${achados.slice(0, 8).map((f) => f.nome).join("; ")}.` : "Pergunte o nome certo."}`);
}

const alterarFornecedor = ferramenta({
  nome: "alterar_fornecedor",
  descricao: "PROPÕE alterar dados de um fornecedor cadastrado (telefone, e-mail, endereço, observação) ou desativá-lo/reativá-lo. O usuário confirma com SIM.",
  entrada: z.object({ fornecedor: z.string().trim().min(2).max(120), ativo: z.boolean().optional().describe("false para desativar, true para reativar"), ...camposContato }).strict(),
  modulos: ACESSO.fornecedoresAlterar,
  async executar(ctx, a) {
    semSomenteLeitura(ctx);
    algumCampo(a, ["fornecedor"]);
    const f = await fornecedorPeloNome(ctx.contas.empresaId, a.fornecedor);
    const resumo = [`Alterar o fornecedor *${f.nomeFantasia || f.nome}*:`, ...mudancas([["Situação", a.ativo === undefined ? undefined : a.ativo ? "ativo" : "desativado"]]), ...linhasContato(a), "", CONFIRMA];
    return { proposta: { resumo: resumo.join("\n"), dados: { fornecedorId: f.id, ...(a.ativo !== undefined ? { ativo: a.ativo } : {}), ...soContato(a) } } };
  },
  async efetivar(ctx, bruto) {
    const { fornecedorId, ...campos } = z.object({ fornecedorId: z.string().uuid() }).passthrough().parse(bruto);
    semSomenteLeitura(ctx);
    const atual = await prisma.fornecedor.findFirst({ where: { id: fornecedorId, empresaId: ctx.contas.empresaId } });
    if (!atual) throw new PedidoIncompleto("Fornecedor não encontrado.");
    const base = semChaves(paraFornecedor(atual), ["id", "codigo", "criadoEm", "atualizadoEm"]);
    const f = await salvarFornecedorDaEmpresa(ctx.contas.empresaId, { ...base, ...campos } as NovoFornecedorInput, fornecedorId);
    return { texto: `Pronto! Fornecedor *${f.nomeFantasia || f.nome}* atualizado.`, registroId: f.id };
  },
});

// ---------------------------------------------------------------------------------------------------------------------
// Produto

const camposProduto = {
  unidade: texto(20),
  precoVenda: z.number().nonnegative().max(100_000_000).optional().describe("Preço de venda em reais"),
  estoqueMinimo: z.number().nonnegative().max(1_000_000).optional(),
  sku: texto(60),
  codigoBarras: texto(60),
  categoria: texto(100),
};
const linhasProduto = (a: { unidade?: string; precoVenda?: number; estoqueMinimo?: number; sku?: string; codigoBarras?: string; categoria?: string }) =>
  mudancas([["Unidade", a.unidade], ["Preço de venda", a.precoVenda, real as never], ["Estoque mínimo", a.estoqueMinimo], ["Código interno", a.sku], ["Código de barras", a.codigoBarras], ["Categoria", a.categoria]]);

const dadosProduto = z.object({ nome: z.string().optional(), unidade: z.string().optional(), precoVenda: z.number().optional(), estoqueMinimo: z.number().optional(), sku: z.string().optional(), codigoBarras: z.string().optional(), categoria: z.string().optional(), ativo: z.boolean().optional() }).strict();

const cadastrarProduto = ferramenta({
  nome: "cadastrar_produto",
  descricao: "PROPÕE cadastrar um produto novo no catálogo (sem entrada de estoque; a quantidade entra por compra ou movimentar_estoque). Precisa do nome. O usuário confirma com SIM.",
  entrada: z.object({ nome: z.string().trim().min(2).max(160), ...camposProduto }).strict(),
  modulos: ACESSO.estoque,
  async executar(ctx, a) {
    semSomenteLeitura(ctx);
    const existe = await prisma.produto.findFirst({ where: { empresaId: ctx.contas.empresaId, nome: { equals: a.nome, mode: "insensitive" } }, select: { id: true } });
    if (existe) throw new PedidoIncompleto(`Já existe o produto "${a.nome}". Pergunte se é para alterar esse.`);
    return { proposta: { resumo: [`Cadastrar o produto *${a.nome}*:`, ...linhasProduto(a), "", CONFIRMA].join("\n"), dados: { ...a } } };
  },
  async efetivar(ctx, bruto) {
    const d = dadosProduto.extend({ nome: z.string() }).parse(bruto);
    semSomenteLeitura(ctx);
    const p = await criarProdutoDaEmpresa(ctx.contas.empresaId, d as NovoProdutoInput);
    return { texto: `Pronto! Produto *${p.nome}* cadastrado.`, registroId: p.id };
  },
});

const alterarProduto = ferramenta({
  nome: "alterar_produto",
  descricao: "PROPÕE alterar um produto do catálogo (nome, preço de venda, unidade, estoque mínimo, códigos) ou desativá-lo/reativá-lo. Saldo e custo não mudam por aqui. O usuário confirma com SIM.",
  entrada: z.object({ produto: z.string().trim().min(2).max(160), novoNome: texto(160), ativo: z.boolean().optional().describe("false para desativar, true para reativar"), ...camposProduto }).strict(),
  modulos: ACESSO.estoque,
  async executar(ctx, a) {
    semSomenteLeitura(ctx);
    algumCampo(a, ["produto"]);
    const p = await produtoPeloNome(ctx.contas.empresaId, a.produto);
    const resumo = [`Alterar o produto *${p.nome}*:`, ...mudancas([["Novo nome", a.novoNome], ["Situação", a.ativo === undefined ? undefined : a.ativo ? "ativo" : "desativado"]]), ...linhasProduto(a), "", CONFIRMA];
    const resto = semChaves(a, ["produto", "novoNome"]);
    const novoNome = a.novoNome;
    return { proposta: { resumo: resumo.join("\n"), dados: { produtoId: p.id, ...resto, ...(novoNome ? { nome: novoNome } : {}) } } };
  },
  async efetivar(ctx, bruto) {
    const { produtoId, ...campos } = dadosProduto.extend({ produtoId: z.string().uuid() }).parse(bruto);
    semSomenteLeitura(ctx);
    const atual = await prisma.produto.findFirst({ where: { id: produtoId, empresaId: ctx.contas.empresaId } });
    if (!atual) throw new PedidoIncompleto("Produto não encontrado.");
    const base = semChaves(paraProduto(atual), ["id", "custoMedio", "criadoEm", "atualizadoEm"]);
    try {
      const p = await atualizarProdutoDaEmpresa(ctx.contas.empresaId, produtoId, { ...base, ...campos } as NovoProdutoInput);
      return { texto: `Pronto! Produto *${p.nome}* atualizado.`, registroId: p.id };
    } catch (erro) {
      if (erro instanceof ErroDeNegocio) throw new PedidoIncompleto(erro.message);
      throw erro;
    }
  },
});

const unificarProdutos = ferramenta({
  nome: "unificar_produtos",
  descricao: "PROPÕE juntar dois cadastros do mesmo produto ('unifica esse cadastro', 'é o mesmo produto', 'está repetido'): saldo, histórico e compras do repetido passam para o certo, e o repetido é desativado. Use os nomes exatos vistos no estoque. O usuário confirma com SIM.",
  entrada: z.object({ manter: z.string().trim().min(2).max(160).describe("Produto que fica (o de nome mais completo, se o usuário não disser)"), repetido: z.string().trim().min(2).max(160).describe("Produto que deixa de existir") }).strict(),
  modulos: ACESSO.estoque,
  async executar(ctx, a) {
    semSomenteLeitura(ctx);
    const [certo, repetido] = [await produtoPeloNome(ctx.contas.empresaId, a.manter), await produtoPeloNome(ctx.contas.empresaId, a.repetido)];
    if (certo.id === repetido.id) throw new PedidoIncompleto(`"${a.manter}" e "${a.repetido}" são o mesmo cadastro. Pergunte quais são os dois.`);
    const saldos = await prisma.saldoEstoque.groupBy({ by: ["produtoId"], where: { empresaId: ctx.contas.empresaId, produtoId: { in: [certo.id, repetido.id] } }, _sum: { quantidade: true } });
    const saldo = (id: string) => saldos.find((s) => s.produtoId === id)?._sum.quantidade ?? 0;
    const n = (v: number) => `${v.toLocaleString("pt-BR", { maximumFractionDigits: 3 })} ${certo.unidade ?? repetido.unidade ?? "un"}`;
    const resumo = [
      "Unificar dois cadastros do estoque:",
      `• Fica: *${certo.nome}* (${n(saldo(certo.id))})`,
      `• Sai: *${repetido.nome}* (${n(saldo(repetido.id))})`,
      `• Saldo depois: ${n(saldo(certo.id) + saldo(repetido.id))}`,
      "O histórico e as compras do que sai passam para o que fica. Não dá para separar de novo depois.",
      "",
      CONFIRMA,
    ];
    return { proposta: { resumo: resumo.join("\n"), dados: { certoId: certo.id, repetidoId: repetido.id } } };
  },
  async efetivar(ctx, bruto) {
    const d = z.object({ certoId: z.string().uuid(), repetidoId: z.string().uuid() }).strict().parse(bruto);
    semSomenteLeitura(ctx);
    const r = await unificarProdutosDaEmpresa(ctx.contas.empresaId, d.certoId, d.repetidoId);
    return { texto: `Pronto! Agora é um produto só: *${r.nome}*, com ${r.saldo.toLocaleString("pt-BR", { maximumFractionDigits: 3 })} em estoque.`, registroId: d.certoId };
  },
});

// ---------------------------------------------------------------------------------------------------------------------
// Funcionário (a ficha; o acesso ao sistema continua no site, com a senha do dono)

async function funcionarioPeloNome(empresaId: string, dito: string) {
  const alvo = normalizarBusca(dito);
  const todos = await prisma.funcionario.findMany({ where: { empresaId }, select: { id: true, nome: true, cargo: true, status: true }, take: 2000 });
  const iguais = todos.filter((f) => normalizarBusca(f.nome) === alvo);
  const achados = iguais.length > 0 ? iguais : todos.filter((f) => alvo.split(" ").every((w) => normalizarBusca(f.nome).includes(w)));
  if (achados.length === 1) return achados[0]!;
  throw new PedidoIncompleto(`Não achei um único funcionário "${dito}". ${achados.length > 1 ? `Pergunte qual: ${achados.slice(0, 8).map((f) => f.nome).join("; ")}.` : "Pergunte o nome certo."}`);
}

const dadosFuncionario = z
  .object({ nome: z.string().optional(), cargo: z.string().optional(), telefone: z.string().optional(), salario: z.number().optional(), dataAdmissao: z.string().optional(), obraId: z.string().uuid().optional(), status: z.enum(["ativo", "inativo"]).optional() })
  .strict();

const camposFuncionario = { cargo: texto(160), telefone: texto(30), salario: z.number().nonnegative().max(10_000_000).optional().describe("Salário em reais"), projeto: texto(120).describe("Projeto onde está alocado") };

const cadastrarFuncionario = ferramenta({
  nome: "cadastrar_funcionario",
  descricao: "PROPÕE cadastrar a ficha de um funcionário (nome, cargo, telefone, salário, projeto). NÃO cria acesso ao sistema: login e senha são pelo site (só o dono). O usuário confirma com SIM.",
  entrada: z.object({ nome: z.string().trim().min(2).max(160), ...camposFuncionario, admissao: data.optional().describe("Sem data, hoje") }).strict(),
  modulos: ACESSO.funcionariosEscrever,
  async executar(ctx, a) {
    semSomenteLeitura(ctx);
    const projeto = a.projeto ? await projetoPeloNome(ctx.contas.empresaId, a.projeto) : undefined;
    const quando = a.admissao ?? ctx.hoje;
    const resumo = [`Cadastrar o funcionário *${a.nome}*:`, ...mudancas([["Cargo", a.cargo], ["Telefone", a.telefone], ["Salário", a.salario, real as never], ["Projeto", projeto?.nome], ["Admissão", dia(quando)]]), "O acesso ao sistema (login e senha) o dono cria pelo site.", "", CONFIRMA];
    return { proposta: { resumo: resumo.join("\n"), dados: { nome: a.nome, cargo: a.cargo ?? "", telefone: a.telefone, salario: a.salario, dataAdmissao: quando, obraId: projeto?.id } } };
  },
  async efetivar(ctx, bruto) {
    const d = dadosFuncionario.extend({ nome: z.string(), dataAdmissao: z.string() }).parse(bruto);
    semSomenteLeitura(ctx);
    const agora = new Date().toISOString();
    const f = await prisma.funcionario.create({
      data: { empresaId: ctx.contas.empresaId, nome: d.nome, cargo: d.cargo ?? "", telefone: d.telefone, dataAdmissao: d.dataAdmissao, obraId: d.obraId, salarioCentavos: paraCentavosOpcional(d.salario), status: "ativo", criadoEm: agora, atualizadoEm: agora },
      select: { id: true },
    });
    return { texto: `Pronto! Funcionário *${d.nome}* cadastrado. O acesso ao sistema é criado pelo dono, no site.`, registroId: f.id };
  },
});

const alterarFuncionario = ferramenta({
  nome: "alterar_funcionario",
  descricao: "PROPÕE alterar a ficha de um funcionário (cargo, telefone, salário, projeto) ou inativá-lo/reativá-lo. O usuário confirma com SIM.",
  entrada: z.object({ funcionario: z.string().trim().min(2).max(160), ...camposFuncionario, ativo: z.boolean().optional().describe("false para inativar, true para reativar") }).strict(),
  modulos: ACESSO.funcionariosEscrever,
  async executar(ctx, a) {
    semSomenteLeitura(ctx);
    algumCampo(a, ["funcionario"]);
    const f = await funcionarioPeloNome(ctx.contas.empresaId, a.funcionario);
    const projeto = a.projeto ? await projetoPeloNome(ctx.contas.empresaId, a.projeto) : undefined;
    const resumo = [`Alterar o funcionário *${f.nome}*:`, ...mudancas([["Cargo", a.cargo], ["Telefone", a.telefone], ["Salário", a.salario, real as never], ["Projeto", projeto?.nome], ["Situação", a.ativo === undefined ? undefined : a.ativo ? "ativo" : "inativo"]]), "", CONFIRMA];
    return { proposta: { resumo: resumo.join("\n"), dados: { funcionarioId: f.id, cargo: a.cargo, telefone: a.telefone, salario: a.salario, obraId: projeto?.id, status: a.ativo === undefined ? undefined : a.ativo ? "ativo" : "inativo" } } };
  },
  async efetivar(ctx, bruto) {
    const { funcionarioId, ...d } = dadosFuncionario.extend({ funcionarioId: z.string().uuid() }).parse(bruto);
    semSomenteLeitura(ctx);
    const r = await prisma.funcionario.updateMany({
      where: { id: funcionarioId, empresaId: ctx.contas.empresaId },
      data: {
        ...(d.cargo !== undefined ? { cargo: d.cargo } : {}),
        ...(d.telefone !== undefined ? { telefone: d.telefone } : {}),
        ...(d.salario !== undefined ? { salarioCentavos: paraCentavosOpcional(d.salario) } : {}),
        ...(d.obraId ? { obraId: d.obraId } : {}),
        ...(d.status ? { status: d.status } : {}),
        atualizadoEm: new Date().toISOString(),
      },
    });
    if (r.count === 0) throw new PedidoIncompleto("Funcionário não encontrado.");
    return { texto: "Pronto! Funcionário atualizado.", registroId: funcionarioId };
  },
});

// ---------------------------------------------------------------------------------------------------------------------
// Orçamento (editar um que ainda não foi aprovado nem recusado)

const dadosAlterarOrcamento = z
  .object({ orcamentoId: z.string().uuid(), versao: z.string(), titulo: z.string().optional(), validadeAte: z.string().optional(), desconto: z.number().optional(), condicoes: z.string().optional(), prazo: z.string().optional(), observacao: z.string().optional() })
  .strict();

const alterarOrcamento = ferramenta({
  nome: "alterar_orcamento",
  descricao: "PROPÕE alterar um orçamento ainda em rascunho ou enviado (título, validade, desconto, condições, prazo, observação). Os itens não mudam por aqui. O usuário confirma com SIM.",
  entrada: z
    .object({ orcamento: z.number().int().positive().describe("Número do orçamento"), titulo: texto(120), validadeAte: data.optional(), desconto: z.number().nonnegative().max(1_000_000_000).optional().describe("Desconto total em reais"), condicoes: texto(1000), prazo: texto(200), observacao: texto(2000) })
    .strict(),
  modulos: ["orcamentos"],
  async executar(ctx, a) {
    semSomenteLeitura(ctx);
    algumCampo(a, ["orcamento"]);
    const registro = await prisma.orcamento.findFirst({ where: { empresaId: ctx.contas.empresaId, numero: a.orcamento }, select: { id: true } });
    if (!registro) throw new PedidoIncompleto(`Não há orçamento nº ${a.orcamento}. Pergunte o número certo.`);
    const o = await obterOrcamento(contexto(ctx), registro.id);
    if (o.status !== "rascunho" && o.status !== "enviado") throw new PedidoIncompleto(`O orçamento nº ${o.numero} está "${o.status}" e não pode mais ser alterado.`);
    if (a.validadeAte && a.validadeAte < o.data) throw new PedidoIncompleto("A validade não pode ser antes da data do orçamento. Pergunte a data.");
    const resumo = [`Alterar o orçamento nº ${o.numero} (${o.clienteNome}):`, ...mudancas([["Título", a.titulo], ["Validade", a.validadeAte, dia as never], ["Desconto", a.desconto, real as never], ["Condições", a.condicoes], ["Prazo", a.prazo], ["Observação", a.observacao]]), "", CONFIRMA];
    return { proposta: { resumo: resumo.join("\n"), dados: { orcamentoId: o.id, versao: o.versao, titulo: a.titulo, validadeAte: a.validadeAte, desconto: a.desconto, condicoes: a.condicoes, prazo: a.prazo, observacao: a.observacao } } };
  },
  async efetivar(ctx, bruto) {
    const d = dadosAlterarOrcamento.parse(bruto);
    semSomenteLeitura(ctx);
    const c = contexto(ctx);
    const o = await obterOrcamento(c, d.orcamentoId);
    const entrada = {
      clienteId: o.clienteId,
      data: o.data,
      validadeAte: d.validadeAte ?? o.validadeAte,
      titulo: d.titulo ?? o.titulo,
      endereco: o.endereco,
      itens: o.itens,
      desconto: d.desconto ?? o.desconto,
      condicoes: d.condicoes ?? o.condicoes,
      prazo: d.prazo ?? o.prazo,
      observacao: d.observacao ?? o.observacao,
    };
    try {
      await salvarOrcamento(c, entrada, d.orcamentoId, d.versao);
    } catch (erro) {
      if (erro instanceof ErroDeNegocio) throw new PedidoIncompleto(erro.message);
      throw erro;
    }
    return { texto: `Pronto! Orçamento nº ${o.numero} atualizado.`, registroId: d.orcamentoId };
  },
});

function contexto(ctx: ContextoFerramenta): ContextoOrcamento {
  return { empresaId: ctx.contas.empresaId, nome: ctx.contas.nome, usuarioId: ctx.usuarioId };
}

export const FERRAMENTAS_DE_EDICAO: Ferramenta[] = [
  cadastrarContaBancaria,
  lancarNoBanco,
  alterarProjeto,
  alterarCliente,
  alterarFornecedor,
  cadastrarProduto,
  alterarProduto,
  unificarProdutos,
  cadastrarFuncionario,
  alterarFuncionario,
  alterarOrcamento,
] as unknown as Ferramenta[];
