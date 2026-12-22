import "server-only";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { ACESSO } from "@/lib/auth/modulos";
import { normalizarDocumento, tipoPessoaDoDocumento } from "@/lib/documento";
import { buscarEmpresaPorCnpj } from "@/lib/lookupPublico";
import { normalizarBusca } from "@/lib/rede/texto";
import { novoClienteSchema } from "@/lib/validacao/clientes";
import { novoFornecedorSchema } from "@/lib/validacao/fornecedores";
import { contaAtiva, transferirEntreContasDaEmpresa } from "../bancosCore.server";
import { criarClienteDaEmpresa } from "../clientesCore.server";
import { salvarFornecedorDaEmpresa } from "../fornecedoresCore.server";
import { contaBancariaPeloNome, data, ferramenta, PedidoIncompleto, real, type ContextoFerramenta, type Ferramenta } from "./ferramentas.server";

// Cadastros (cliente, fornecedor) e transferência entre contas pelo WhatsApp. Tudo grava só com o SIM da pessoa.

const CONFIRMA = "Responda *SIM* para confirmar ou *NÃO* para cancelar.";
const texto = (max: number) => z.string().trim().min(1).max(max).optional();
const dia = (d: string) => d.split("-").reverse().join("/");

function semSomenteLeitura(ctx: ContextoFerramenta) {
  if (ctx.somenteLeitura) throw new PedidoIncompleto("A empresa está em modo somente leitura (o teste acabou): não dá para cadastrar nem lançar. Diga isso ao usuário.");
}

const digitos = (t: string) => t.replace(/\D/g, "");

/** Completa o que falta com os dados públicos do CNPJ (razão social, endereço, contato). CPF não tem consulta. */
async function dadosDoCnpj(documento: string) {
  return digitos(documento).length === 14 ? await buscarEmpresaPorCnpj(documento) : null;
}

const linhaDe = (rotulo: string, valor?: string | null) => (valor ? [`• ${rotulo}: ${valor}`] : []);

// ---------------------------------------------------------------------------------------------------------------------
// Clientes

export async function clientePeloNome(empresaId: string, dito: string) {
  const alvo = normalizarBusca(dito);
  const nums = digitos(dito);
  const clientes = await prisma.cliente.findMany({ where: { empresaId }, select: { id: true, razaoSocial: true, nomeFantasia: true, documento: true, codigo: true }, take: 5000 });
  const achados = nums.length >= 11 ? clientes.filter((c) => c.documento === nums) : [];
  if (achados.length === 1) return achados[0]!;
  const exatos = clientes.filter((c) => normalizarBusca(c.razaoSocial) === alvo || (c.nomeFantasia && normalizarBusca(c.nomeFantasia) === alvo));
  if (exatos.length === 1) return exatos[0]!;
  const palavras = alvo.split(" ").filter(Boolean);
  const parecidos = clientes.filter((c) => palavras.every((w) => normalizarBusca(`${c.razaoSocial} ${c.nomeFantasia ?? ""}`).includes(w)));
  if (parecidos.length === 1) return parecidos[0]!;
  if (parecidos.length > 1) throw new PedidoIncompleto(`Mais de um cliente combina com "${dito}". Pergunte qual: ${parecidos.slice(0, 8).map((c) => `${c.nomeFantasia || c.razaoSocial} (${c.documento})`).join("; ")}.`);
  throw new PedidoIncompleto(`Não há cliente "${dito}". Pergunte se é para cadastrar (precisa do CPF ou CNPJ).`);
}

const buscarCliente = ferramenta({
  nome: "buscar_cliente",
  descricao: "Procura clientes cadastrados por nome, nome fantasia, CPF/CNPJ ou cidade. Só consulta.",
  entrada: z.object({ busca: z.string().trim().min(2).max(80) }).strict(),
  modulos: ACESSO.clientesLer,
  async executar(ctx, a) {
    const nums = digitos(a.busca);
    const achados = await prisma.cliente.findMany({
      where: {
        empresaId: ctx.contas.empresaId,
        OR: [
          { razaoSocial: { contains: a.busca, mode: "insensitive" } },
          { nomeFantasia: { contains: a.busca, mode: "insensitive" } },
          { cidade: { contains: a.busca, mode: "insensitive" } },
          ...(nums.length >= 3 ? [{ documento: { contains: nums } }] : []),
        ],
      },
      select: { codigo: true, razaoSocial: true, nomeFantasia: true, documento: true, cidade: true, estado: true, telefone: true, email: true },
      orderBy: { razaoSocial: "asc" },
      take: 9,
    });
    return { dados: { encontrados: achados.length, clientes: achados.slice(0, 8), aviso: achados.length > 8 ? "Há mais; peça para refinar a busca." : undefined } };
  },
});

const dadosCliente = z.object({ cliente: novoClienteSchema }).strict();

const cadastrarCliente = ferramenta({
  nome: "cadastrar_cliente",
  descricao:
    "PROPÕE cadastrar um cliente. CPF ou CNPJ é obrigatório; com CNPJ, razão social, endereço e contato vêm da Receita sozinhos (não pergunte). Com CPF, precisa do nome. Telefone, e-mail e endereço só se a pessoa disser. O usuário confirma com SIM.",
  entrada: z
    .object({
      documento: z.string().trim().min(11).max(20).describe("CPF ou CNPJ, como a pessoa disse"),
      nome: texto(200).describe("Nome ou razão social; obrigatório só para CPF"),
      telefone: texto(30),
      email: texto(180),
      cep: texto(10),
      logradouro: texto(200),
      numero: texto(20),
      bairro: texto(100),
      cidade: texto(100),
      estado: texto(2),
    })
    .strict(),
  modulos: ACESSO.clientesCriar,
  async executar(ctx, a) {
    semSomenteLeitura(ctx);
    const doc = normalizarDocumento(a.documento) ?? "";
    if (!tipoPessoaDoDocumento(doc)) throw new PedidoIncompleto("O CPF/CNPJ não é válido (confira os números). Pergunte de novo.");
    const empresaId = ctx.contas.empresaId;
    const igual = await prisma.cliente.findFirst({ where: { empresaId, documento: doc }, select: { razaoSocial: true, codigo: true } });
    if (igual) throw new PedidoIncompleto(`Já existe um cliente com esse documento: ${igual.razaoSocial} (código ${igual.codigo}). Diga isso à pessoa.`);

    const receita = await dadosDoCnpj(doc);
    const razao = a.nome ?? receita?.razaoSocial ?? receita?.nome;
    if (!razao) throw new PedidoIncompleto(digitos(doc).length === 14 ? "Não consegui consultar esse CNPJ agora. Pergunte o nome ou razão social do cliente." : "Qual é o nome do cliente? (CPF não tem consulta automática)");
    const campos = {
      documento: doc,
      razaoSocial: razao,
      nomeFantasia: receita?.nomeFantasia && receita.nomeFantasia !== razao ? receita.nomeFantasia : undefined,
      telefone: a.telefone ?? receita?.telefone,
      email: a.email ?? receita?.email,
      cep: a.cep ?? receita?.cep,
      logradouro: a.logradouro ?? receita?.logradouro,
      numero: a.numero ?? receita?.numero,
      bairro: a.bairro ?? receita?.bairro,
      cidade: a.cidade ?? receita?.cidade,
      estado: (a.estado ?? receita?.estado)?.toUpperCase(),
    };
    const limpo = Object.fromEntries(Object.entries(campos).filter(([, v]) => v !== undefined && v !== ""));
    const lido = novoClienteSchema.safeParse(limpo);
    if (!lido.success) throw new PedidoIncompleto(`${lido.error.issues[0]?.message ?? "Dados inválidos"}. Pergunte o dado correto.`);

    const linhas = [
      `Cadastrar o cliente${receita ? " (dados da Receita)" : ""}:`,
      `• ${tipoPessoaDoDocumento(doc) === "pj" ? "CNPJ" : "CPF"}: ${doc}`,
      `• Nome: ${lido.data.razaoSocial}`,
      ...linhaDe("Fantasia", lido.data.nomeFantasia),
      ...linhaDe("Telefone", lido.data.telefone),
      ...linhaDe("E-mail", lido.data.email),
      ...linhaDe("Endereço", [[lido.data.logradouro, lido.data.numero].filter(Boolean).join(", "), lido.data.bairro, [lido.data.cidade, lido.data.estado].filter(Boolean).join("/")].filter(Boolean).join(" · ")),
      ...(receita?.situacaoCadastral && receita.situacaoCadastral !== "ATIVA" ? [`⚠ Situação na Receita: ${receita.situacaoCadastral}`] : []),
      "",
      CONFIRMA,
    ];
    return { proposta: { resumo: linhas.join("\n"), dados: { cliente: lido.data } } };
  },
  async efetivar(ctx, bruto) {
    const d = dadosCliente.parse(bruto);
    semSomenteLeitura(ctx);
    const c = await criarClienteDaEmpresa(ctx.contas.empresaId, d.cliente);
    return { texto: `Pronto! Cliente *${c.razaoSocial}* cadastrado (código ${c.codigo}).`, registroId: c.id };
  },
});

// ---------------------------------------------------------------------------------------------------------------------
// Fornecedores

const dadosFornecedor = z.object({ fornecedor: novoFornecedorSchema }).strict();

const cadastrarFornecedor = ferramenta({
  nome: "cadastrar_fornecedor",
  descricao: "PROPÕE cadastrar um fornecedor. Só o nome é obrigatório; com CNPJ, os dados vêm da Receita sozinhos. O usuário confirma com SIM.",
  entrada: z
    .object({
      nome: texto(160),
      documento: texto(20).describe("CNPJ ou CPF, se a pessoa disser"),
      telefone: texto(30),
      email: texto(180),
    })
    .strict()
    .refine((a) => a.nome || a.documento, "informe o nome ou o CNPJ"),
  modulos: ACESSO.fornecedoresCriar,
  async executar(ctx, a) {
    semSomenteLeitura(ctx);
    const empresaId = ctx.contas.empresaId;
    const doc = a.documento ? normalizarDocumento(a.documento) : undefined;
    if (a.documento && !tipoPessoaDoDocumento(doc ?? "")) throw new PedidoIncompleto("O CNPJ/CPF não é válido (confira os números). Pergunte de novo.");
    if (doc) {
      const igual = await prisma.fornecedor.findFirst({ where: { empresaId, documento: doc }, select: { nome: true } });
      if (igual) throw new PedidoIncompleto(`Esse documento já é do fornecedor "${igual.nome}". Diga isso à pessoa.`);
    }
    const receita = doc ? await dadosDoCnpj(doc) : null;
    const nome = a.nome ?? receita?.razaoSocial ?? receita?.nome;
    if (!nome) throw new PedidoIncompleto("Não consegui consultar esse CNPJ agora. Pergunte o nome do fornecedor.");
    const mesmoNome = await prisma.fornecedor.findFirst({ where: { empresaId, nome: { equals: nome, mode: "insensitive" } }, select: { nome: true } });
    if (mesmoNome) throw new PedidoIncompleto(`Já existe o fornecedor "${mesmoNome.nome}". Diga isso à pessoa.`);
    const campos = {
      nome,
      documento: doc,
      nomeFantasia: receita?.nomeFantasia && receita.nomeFantasia !== nome ? receita.nomeFantasia : undefined,
      situacaoReceita: receita?.situacaoCadastral,
      telefone: a.telefone ?? receita?.telefone,
      email: a.email ?? receita?.email,
      cep: receita?.cep,
      logradouro: receita?.logradouro,
      numero: receita?.numero,
      bairro: receita?.bairro,
      cidade: receita?.cidade,
      estado: receita?.estado,
    };
    const lido = novoFornecedorSchema.safeParse(Object.fromEntries(Object.entries(campos).filter(([, v]) => v !== undefined && v !== "")));
    if (!lido.success) throw new PedidoIncompleto(`${lido.error.issues[0]?.message ?? "Dados inválidos"}. Pergunte o dado correto.`);
    const linhas = [
      `Cadastrar o fornecedor${receita ? " (dados da Receita)" : ""}:`,
      `• Nome: ${lido.data.nome}`,
      ...linhaDe("CNPJ/CPF", lido.data.documento),
      ...linhaDe("Telefone", lido.data.telefone),
      ...linhaDe("E-mail", lido.data.email),
      ...linhaDe("Cidade", [lido.data.cidade, lido.data.estado].filter(Boolean).join("/")),
      "",
      CONFIRMA,
    ];
    return { proposta: { resumo: linhas.join("\n"), dados: { fornecedor: lido.data } } };
  },
  async efetivar(ctx, bruto) {
    const d = dadosFornecedor.parse(bruto);
    semSomenteLeitura(ctx);
    const f = await salvarFornecedorDaEmpresa(ctx.contas.empresaId, d.fornecedor);
    return { texto: `Pronto! Fornecedor *${f.nome}* cadastrado.`, registroId: f.id };
  },
});

// ---------------------------------------------------------------------------------------------------------------------
// Transferência entre contas bancárias

const dadosTransferencia = z
  .object({ origemId: z.string().uuid(), destinoId: z.string().uuid(), valor: z.number().positive().max(100_000_000), data, descricao: z.string().max(200).optional() })
  .strict();

const transferirEntreContas = ferramenta({
  nome: "transferir_entre_contas",
  descricao: "PROPÕE transferir dinheiro entre duas contas bancárias/caixas da empresa (não é despesa nem receita). A data não pode ser futura; sem data, hoje. O usuário confirma com SIM.",
  entrada: z
    .object({
      origem: z.string().trim().min(1).max(100).describe("Conta de onde sai"),
      destino: z.string().trim().min(1).max(100).describe("Conta para onde vai"),
      valor: z.number().positive().max(100_000_000),
      data: data.optional(),
      descricao: texto(200),
    })
    .strict(),
  modulos: ["bancos"],
  async executar(ctx, a) {
    semSomenteLeitura(ctx);
    const empresaId = ctx.contas.empresaId;
    const origem = await contaBancariaPeloNome(empresaId, a.origem);
    const destino = await contaBancariaPeloNome(empresaId, a.destino);
    if (origem.id === destino.id) throw new PedidoIncompleto("Origem e destino são a mesma conta. Pergunte a conta certa.");
    const quando = a.data ?? ctx.hoje;
    try {
      await contaAtiva(empresaId, origem.id, quando);
      await contaAtiva(empresaId, destino.id, quando);
    } catch (erro) {
      throw new PedidoIncompleto(`${erro instanceof Error ? erro.message : "Data inválida"} Diga isso e pergunte a data.`);
    }
    const resumo = [`Transferir ${real(a.valor)} em ${dia(quando)}:`, `${origem.nome} → ${destino.nome}`, ...(a.descricao ? [`Obs.: ${a.descricao}`] : []), "Não conta como despesa nem como receita.", "", CONFIRMA];
    return { proposta: { resumo: resumo.join("\n"), dados: { origemId: origem.id, destinoId: destino.id, valor: a.valor, data: quando, descricao: a.descricao } } };
  },
  async efetivar(ctx, bruto) {
    const d = dadosTransferencia.parse(bruto);
    semSomenteLeitura(ctx);
    const r = await transferirEntreContasDaEmpresa({ empresaId: ctx.contas.empresaId, nome: ctx.contas.nome }, d);
    return { texto: `Pronto! ${real(d.valor)} transferidos: ${r.origem} → ${r.destino}.` };
  },
});

export const FERRAMENTAS_DE_CADASTRO: Ferramenta[] = [buscarCliente, cadastrarCliente, cadastrarFornecedor, transferirEntreContas] as unknown as Ferramenta[];
