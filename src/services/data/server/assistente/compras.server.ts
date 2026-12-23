import "server-only";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { ACESSO } from "@/lib/auth/modulos";
import { formatarNumeroCompra, totalDoItem } from "@/lib/compras";
import { formasPagamento } from "@/lib/categorias";
import { lerChaveNfe } from "@/lib/nfe/chaveAcesso";
import { ErroXml } from "@/lib/nfe/xml";
import { normalizarBusca } from "@/lib/rede/texto";
import { ajustarParcelas, comOrientacao, real, totalDaEntrada } from "@/lib/whatsapp/compraConversa";
import type { CompraDetalhe, EntradaCompra, ItemCompra } from "@/types";
import { cancelarCompra, efetivarCompra, salvarCompra, type ContextoCompra } from "../comprasCore.server";
import { entradaDaCompra, fornecedorDaNota, identificarDaConversa, itensParaEscolher, rascunhoDaConversa, rascunhoDoXml, textoDoRascunhoAtual } from "../compraConversaCore.server";
import { baixarConta } from "../contasCore.server";
import { garantirDeposito } from "../depositoCore.server";
import { resolverProdutoComTx } from "../estoqueCore.server";
import { listarRecebidas, xmlDaRecebida } from "../notasRecebidasCore.server";
import { produtoPeloNome } from "./estoque.server";
import { avisoDeEncerrado, contaBancariaPeloNome, data, ferramenta, PedidoIncompleto, type ContextoFerramenta, type Ferramenta } from "./ferramentas.server";

// Compra de mercadoria inteira pela conversa. Montar e ajustar o RASCUNHO grava na hora (não mexe em estoque nem em
// dinheiro); efetivar e cancelar só com o SIM da pessoa.

const numeroDaCompra = z.number().int().positive().optional().describe("Número da compra (ex.: 12). Sem ele, a última em rascunho desta pessoa.");
const nomeDeLocal = z.string().trim().min(1).max(120);
const quantidade = z.number().positive().max(1_000_000_000);
const valor = z.number().min(0).max(100_000_000);
const FORMAS = formasPagamento as [string, ...string[]];
const CONFIRMA = "Responda *SIM* para confirmar ou *NÃO* para cancelar.";

function contexto(ctx: ContextoFerramenta, escrever: boolean): ContextoCompra {
  if (escrever && ctx.somenteLeitura) {
    throw new PedidoIncompleto("A empresa está em modo somente leitura (o teste acabou): não dá para lançar compras. Diga isso ao usuário.");
  }
  return { empresaId: ctx.contas.empresaId, nome: ctx.contas.nome };
}

/** "Depósito" ou o nome de um projeto ativo → id. Ambíguo ou desconhecido vira pergunta. */
async function localPeloNome(c: ContextoCompra, nome: string): Promise<string> {
  const alvo = normalizarBusca(nome);
  if (alvo === "deposito" || alvo === "estoque") return garantirDeposito(c.empresaId);
  const obras = await prisma.obra.findMany({
    where: { empresaId: c.empresaId, ehDeposito: false, status: { in: ["em_andamento", "pausada"] } },
    select: { id: true, nome: true },
    orderBy: { atualizadoEm: "desc" },
    take: 200,
  });
  const iguais = obras.filter((o) => normalizarBusca(o.nome) === alvo);
  const achadas = iguais.length > 0 ? iguais : obras.filter((o) => normalizarBusca(o.nome).includes(alvo));
  if (achadas.length === 1) return achadas[0]!.id;
  const opcoes = (achadas.length > 1 ? achadas : obras).slice(0, 10).map((o) => o.nome);
  throw new PedidoIncompleto(`${(achadas.length === 0 && (await avisoDeEncerrado(c.empresaId, nome))) || `Não achei um único projeto "${nome}". `}Pergunte qual: ${["Depósito", ...opcoes].join("; ")}.`);
}

/** O que volta para a IA depois de gravar o rascunho: o texto pronto, para ela repassar sem alterar números. */
async function resultadoDoRascunho(c: ContextoCompra, id: string, opcoes: { aviso?: string; seguir?: boolean } = {}) {
  const compra = await rascunhoPorId(c, id);
  const texto = comOrientacao(await textoDoRascunhoAtual(c, compra), opcoes.aviso);
  return {
    dados: { enviar_ao_usuario_exatamente: texto },
    ...(opcoes.seguir ? {} : { responder: texto }),
    registroId: id,
  };
}

async function rascunhoPorId(c: ContextoCompra, id: string): Promise<CompraDetalhe> {
  const linha = await prisma.compra.findFirstOrThrow({ where: { id, empresaId: c.empresaId }, select: { numero: true } });
  return rascunhoDaConversa(c, linha.numero);
}

const verCompra = ferramenta({
  nome: "ver_compra",
  descricao: "Mostra a compra em rascunho (itens numerados, produtos, destino e pagamento) e lista as outras pendentes. Use para 'ver a compra', 'o que falta', 'compras pendentes'.",
  entrada: z.object({ compra: numeroDaCompra }).strict(),
  modulos: ACESSO.captura,
  async executar(ctx, a) {
    const c = contexto(ctx, false);
    const pendentes = await prisma.compra.findMany({
      where: { empresaId: c.empresaId, status: "rascunho" },
      orderBy: { atualizadoEm: "desc" },
      take: 10,
      select: { numero: true, fornecedorNome: true, valorTotalCentavos: true, criadoPor: true },
    });
    if (pendentes.length === 0) return { dados: { aviso: "Não há compra em rascunho." } };
    const compra = await rascunhoDaConversa(c, a.compra ?? (pendentes.find((p) => p.criadoPor === c.nome) ?? pendentes[0]!).numero);
    return {
      dados: {
        enviar_ao_usuario_exatamente: await textoDoRascunhoAtual(c, compra),
        outras_pendentes: pendentes.filter((p) => p.numero !== compra.numero).map((p) => `${formatarNumeroCompra(p.numero)} ${p.fornecedorNome} ${real(Number(p.valorTotalCentavos) / 100)}`),
      },
    };
  },
});

const lancarCompra = ferramenta({
  nome: "lancar_compra",
  descricao:
    "Cria o RASCUNHO de uma compra de mercadoria SEM nota em XML (a pessoa conta o que comprou). Precisa de fornecedor e dos itens com quantidade e valor. Não mexe no estoque nem no financeiro: depois a pessoa confere e conclui (concluir_compra).",
  entrada: z
    .object({
      fornecedor: z.string().trim().min(1).max(200),
      itens: z
        .array(z.object({ descricao: z.string().trim().min(1).max(300), quantidade, valor_unitario: valor.optional(), valor_total: valor.optional(), unidade: z.string().trim().max(20).optional() }).strict())
        .min(1)
        .max(100),
      data: data.optional().describe("Data da compra; padrão hoje"),
      projeto: nomeDeLocal.optional().describe("Destino de tudo; padrão Depósito"),
      forma_pagamento: z.enum(FORMAS).optional(),
      parcelas: z.number().int().min(1).max(60).optional(),
      primeiro_vencimento: data.optional(),
    })
    .strict(),
  modulos: ACESSO.captura,
  async executar(ctx, a) {
    const c = contexto(ctx, true);
    const semValor = a.itens.find((i) => i.valor_unitario === undefined && i.valor_total === undefined);
    if (semValor) throw new PedidoIncompleto(`Falta o valor de "${semValor.descricao}". Pergunte quanto custou.`);
    const destino = a.projeto ? await localPeloNome(c, a.projeto) : await garantirDeposito(c.empresaId);
    const fornecedor = await fornecedorDaNota(c.empresaId, a.fornecedor);
    const itens: ItemCompra[] = a.itens.map((i) => {
      const unitario = i.valor_unitario ?? Math.round((i.valor_total! / i.quantidade) * 1_000_000) / 1_000_000;
      return { descricao: i.descricao, unidade: i.unidade ?? "un", quantidade: i.quantidade, valorUnitario: unitario, desconto: 0, valorTotal: totalDoItem(i.quantidade, unitario, 0), obraId: destino };
    });
    const entrada: EntradaCompra = {
      origem: "manual",
      fornecedorId: fornecedor.id,
      fornecedorNome: fornecedor.nome,
      dataCompra: a.data ?? ctx.hoje,
      obraId: destino,
      formaPagamento: a.forma_pagamento,
      frete: 0,
      seguro: 0,
      outrasDespesas: 0,
      observacao: "Lançada pela conversa no WhatsApp.",
      comprovanteUrl: "",
      itens,
    };
    entrada.parcelas = ajustarParcelas([], totalDaEntrada(entrada), entrada.dataCompra, { quantas: a.parcelas, primeiroVencimento: a.primeiro_vencimento });
    await identificarDaConversa(c, entrada);
    const semData = !a.primeiro_vencimento && ((a.parcelas ?? 1) > 1 || a.forma_pagamento === "cartao_credito" || a.forma_pagamento === "boleto");
    return resultadoDoRascunho(c, (await salvarCompra(c, entrada)).id, {
      aviso: semData ? "Você não disse o vencimento, então usei a data da compra. Se for outro, diga, por exemplo, “a primeira dia 10”." : undefined,
    });
  },
});

const mudancaDeItem = z
  .object({
    item: z.number().int().positive().describe("Número do item como aparece na compra"),
    produto: z.string().trim().min(1).max(200).optional().describe("Produto do estoque que este item é"),
    produto_novo: z.string().trim().min(1).max(200).optional().describe("Nome para cadastrar um produto novo para este item"),
    por_embalagem: quantidade.optional().describe("Quantas unidades de estoque vêm em 1 unidade da nota (caixa com 12 → 12)"),
    quantidade: quantidade.optional(),
    valor_unitario: valor.optional(),
    projeto: nomeDeLocal.optional().describe("Destino do item inteiro ('Depósito' ou nome do projeto)"),
    dividir: z.array(z.object({ projeto: nomeDeLocal, quantidade }).strict()).max(20).optional().describe("Parte da quantidade para cada projeto; o resto fica no destino do item"),
    remover: z.boolean().optional(),
  })
  .strict();

const ajustarCompra = ferramenta({
  nome: "ajustar_compra",
  descricao:
    "Muda uma compra que ainda está em rascunho: produto de cada item, conversão de embalagem, quantidades, destino (Depósito ou projeto, inteiro ou dividido), fornecedor, frete, forma de pagamento e parcelas. Grava na hora, sem SIM.",
  entrada: z
    .object({
      compra: numeroDaCompra,
      itens: z.array(mudancaDeItem).max(100).optional(),
      projeto_de_tudo: nomeDeLocal.optional(),
      novos_itens: z.array(z.object({ descricao: z.string().trim().min(1).max(300), quantidade, valor_unitario: valor }).strict()).max(50).optional(),
      fornecedor: z.string().trim().min(1).max(200).optional(),
      data: data.optional(),
      frete: valor.optional(),
      outras_despesas: valor.optional(),
      forma_pagamento: z.enum(FORMAS).optional(),
      parcelas: z.number().int().min(1).max(60).optional(),
      primeiro_vencimento: data.optional(),
      vai_concluir: z.boolean().default(false).describe("true só se, na MESMA mensagem, o usuário também mandou concluir: depois desta, chame concluir_compra"),
    })
    .strict(),
  modulos: ACESSO.captura,
  async executar(ctx, a) {
    const c = contexto(ctx, true);
    const compra = await rascunhoDaConversa(c, a.compra);
    const e = entradaDaCompra(compra);

    if (a.fornecedor) {
      const f = await fornecedorDaNota(c.empresaId, a.fornecedor);
      e.fornecedorId = f.id;
      e.fornecedorNome = f.nome;
    }
    if (a.data) e.dataCompra = a.data;
    if (a.frete !== undefined) e.frete = a.frete;
    if (a.outras_despesas !== undefined) e.outrasDespesas = a.outras_despesas;
    if (a.forma_pagamento) e.formaPagamento = a.forma_pagamento;
    if (a.projeto_de_tudo) {
      const id = await localPeloNome(c, a.projeto_de_tudo);
      e.obraId = id;
      e.itens = e.itens.map((i) => ({ ...i, obraId: id, destinos: [] }));
    }

    const remover = new Set<number>();
    for (const m of a.itens ?? []) {
      const item = e.itens[m.item - 1];
      if (!item) throw new PedidoIncompleto(`A compra tem ${e.itens.length} itens; não existe o item ${m.item}.`);
      if (m.remover) remover.add(m.item - 1);
      if (m.produto) item.produtoId = (await produtoPeloNome(c.empresaId, m.produto, { novo: true, seNovo: "Se for produto novo, use produto_novo com o nome completo." })).id;
      if (m.produto_novo) item.produtoId = (await prisma.$transaction((tx) => resolverProdutoComTx(tx, c.empresaId, m.produto_novo!))).id;
      if (m.por_embalagem !== undefined) item.fatorConversao = m.por_embalagem;
      if (m.quantidade !== undefined) item.quantidade = m.quantidade;
      if (m.valor_unitario !== undefined) item.valorUnitario = m.valor_unitario;
      if (m.projeto) {
        item.obraId = await localPeloNome(c, m.projeto);
        item.destinos = [];
      }
      if (m.dividir) {
        const destinos = [];
        for (const d of m.dividir) destinos.push({ obraId: await localPeloNome(c, d.projeto), quantidade: d.quantidade });
        item.destinos = destinos;
      }
    }
    e.itens = e.itens.filter((_, i) => !remover.has(i));
    for (const n of a.novos_itens ?? []) {
      e.itens.push({ descricao: n.descricao, unidade: "un", quantidade: n.quantidade, valorUnitario: n.valor_unitario, desconto: 0, valorTotal: totalDoItem(n.quantidade, n.valor_unitario, 0), obraId: e.obraId });
    }
    if (e.itens.length === 0) throw new PedidoIncompleto("A compra ficaria sem itens. Pergunte se o usuário quer cancelar a compra.");

    e.parcelas = ajustarParcelas(compra.parcelas, totalDaEntrada(e), e.dataCompra, { quantas: a.parcelas, primeiroVencimento: a.primeiro_vencimento });
    if (a.fornecedor || a.novos_itens) await identificarDaConversa(c, e);
    await salvarCompra(c, e, compra.id);
    return resultadoDoRascunho(c, compra.id, { seguir: a.vai_concluir });
  },
});

const dadosConclusao = z
  .object({ compraId: z.string().uuid(), retrato: z.string(), pagoEm: data.optional(), contaBancariaId: z.string().uuid().optional() })
  .strict();

/** O que foi mostrado no resumo; se mudar antes do SIM, a confirmação não vale. */
const retratoDa = (c: CompraDetalhe) => JSON.stringify(entradaDaCompra(c), (chave, v) => (chave === "comprovanteUrl" ? undefined : v));

const concluirCompra = ferramenta({
  nome: "concluir_compra",
  descricao:
    "PROPÕE efetivar a compra em rascunho: dá entrada no estoque e gera as contas a pagar. Use quando o usuário disser 'concluir', 'pode lançar', 'está certo'. O usuário confirma com SIM. Se ele disser que já pagou, informe ja_pago.",
  entrada: z
    .object({
      compra: numeroDaCompra,
      ja_pago: z.boolean().default(false),
      pago_em: data.optional(),
      conta_bancaria: z.string().trim().min(1).max(100).optional().describe("Conta de onde saiu o dinheiro, se o usuário disser"),
      cadastrar_novos: z.boolean().default(false).describe("true só se o usuário disser que os produtos sem escolha são todos novos"),
    })
    .strict(),
  modulos: ACESSO.captura,
  async executar(ctx, a) {
    const c = contexto(ctx, true);
    const compra = await rascunhoDaConversa(c, a.compra);
    if (compra.valorTotal <= 0) throw new PedidoIncompleto("A compra está sem valor. Pergunte quanto custou.");

    // Produto parecido já existe: não cadastra outro sem a pessoa dizer (era assim que nascia cadastro repetido).
    if (!a.cadastrar_novos && (await itensParaEscolher(c, compra)).length > 0) {
      const texto = `Antes de concluir, falta dizer qual é o produto.\n\n${await textoDoRascunhoAtual(c, compra)}`;
      return { dados: { enviar_ao_usuario_exatamente: texto }, responder: texto, registroId: compra.id };
    }

    const conta = a.conta_bancaria ? await contaBancariaPeloNome(c.empresaId, a.conta_bancaria) : null;

    const novos = compra.itens.filter((i) => !i.produtoId).map((i) => i.descricao);
    const pagoEm = a.ja_pago ? (a.pago_em ?? ctx.hoje) : undefined;
    const linhas = [
      await textoDoRascunhoAtual(c, compra, { semEscolha: true }),
      "",
      ...(novos.length > 0 ? [`Vou cadastrar ${novos.length} produto(s) novo(s).`] : []),
      ...(pagoEm ? [`Já pago em ${pagoEm.split("-").reverse().join("/")}${conta ? `, pela conta ${conta.nome}` : ""}: as parcelas entram como pagas.`] : []),
      "Ao confirmar, os produtos entram no estoque e a conta vai para o financeiro.",
      CONFIRMA,
    ];
    return { proposta: { resumo: linhas.join("\n"), dados: { compraId: compra.id, retrato: retratoDa(compra), pagoEm, contaBancariaId: conta?.id } } };
  },
  async efetivar(ctx, bruto) {
    const d = dadosConclusao.parse(bruto);
    const c = contexto(ctx, true);
    const compra = await rascunhoPorId(c, d.compraId);
    if (retratoDa(compra) !== d.retrato) throw new PedidoIncompleto("A compra mudou depois do resumo. Peça para concluir de novo e conferir.");

    if (compra.itens.some((i) => !i.produtoId)) {
      const entrada = entradaDaCompra(compra);
      await prisma.$transaction(async (tx) => {
        for (const item of entrada.itens) if (!item.produtoId) item.produtoId = (await resolverProdutoComTx(tx, c.empresaId, item.descricao)).id;
      });
      await salvarCompra(c, entrada, compra.id);
    }
    const { contasCriadas } = await efetivarCompra(c, compra.id);

    let situacao = contasCriadas === 1 ? "A conta ficou em aberto no financeiro." : `${contasCriadas} parcelas entraram no contas a pagar.`;
    if (d.pagoEm) {
      const { contaFinanceiraId } = await prisma.compra.findFirstOrThrow({ where: { id: compra.id, empresaId: c.empresaId }, select: { contaFinanceiraId: true } });
      const principal = contaFinanceiraId ? await prisma.contaFinanceira.findFirst({ where: { id: contaFinanceiraId, empresaId: c.empresaId }, select: { id: true, parcelamentoId: true } }) : null;
      const abertas = principal
        ? await prisma.contaFinanceira.findMany({
            where: { empresaId: c.empresaId, status: "em_aberto", ...(principal.parcelamentoId ? { parcelamentoId: principal.parcelamentoId } : { id: principal.id }) },
            select: { id: true },
          })
        : [];
      // A compra já está efetivada: se a baixa falhar, avisa em vez de dizer que nada foi feito.
      try {
        for (const conta of abertas) await baixarConta(ctx.contas, { contaId: conta.id, dataBaixa: d.pagoEm, contaBancariaId: d.contaBancariaId });
        situacao = "Lançada como paga.";
      } catch (erro) {
        situacao = `A compra entrou, mas a baixa não saiu (${erro instanceof Error ? erro.message : "erro"}). Peça para dar baixa na conta.`;
      }
    }
    return { texto: `Pronto! Compra ${formatarNumeroCompra(compra.numero)} efetivada: ${compra.fornecedorNome}, ${real(compra.valorTotal)}. Estoque atualizado. ${situacao}`, registroId: compra.id };
  },
});

const dadosCancelamento = z.object({ compraId: z.string().uuid() }).strict();

const cancelarRascunho = ferramenta({
  nome: "cancelar_compra",
  descricao: "PROPÕE cancelar uma compra que ainda está em rascunho. O usuário confirma com SIM.",
  entrada: z.object({ compra: numeroDaCompra }).strict(),
  modulos: ACESSO.captura,
  async executar(ctx, a) {
    const c = contexto(ctx, true);
    const compra = await rascunhoDaConversa(c, a.compra);
    return {
      proposta: {
        resumo: `Cancelar a compra ${formatarNumeroCompra(compra.numero)} (${compra.fornecedorNome}, ${real(compra.valorTotal)})?\n${CONFIRMA}`,
        dados: { compraId: compra.id },
      },
    };
  },
  async efetivar(ctx, bruto) {
    const { compraId } = dadosCancelamento.parse(bruto);
    const c = contexto(ctx, true);
    await rascunhoPorId(c, compraId);
    await cancelarCompra(c, { id: compraId, motivo: "Cancelada pelo WhatsApp" });
    return { texto: "Compra cancelada. Nada entrou no estoque nem no financeiro.", registroId: compraId };
  },
});

const notasNaSefaz = ferramenta({
  nome: "notas_na_sefaz",
  descricao: "Lista as notas fiscais emitidas contra o CNPJ da empresa que ainda não foram lançadas como compra.",
  entrada: z.object({}).strict(),
  modulos: ACESSO.captura,
  async executar(ctx) {
    const r = await listarRecebidas(contexto(ctx, false).empresaId);
    if (!r.ativa) return { dados: { aviso: "A busca na SEFAZ não está ativada para esta empresa. Peça o arquivo XML ou a foto da nota." } };
    return {
      dados: {
        ...(r.teste ? { aviso: "Ambiente de teste: não são as compras reais." } : {}),
        notas: r.notas.filter((n) => !n.compra && !n.cancelada).slice(0, 15).map((n) => ({ chave: n.chave, emitente: n.emitente, valor: n.valor, data: n.data })),
      },
    };
  },
});

const compraPelaChave = ferramenta({
  nome: "compra_pela_chave",
  descricao: "Busca na SEFAZ a nota pela chave de acesso (44 números) e cria o rascunho da compra com os itens dela.",
  entrada: z.object({ chave: z.string().trim().min(44).max(80) }).strict(),
  modulos: ACESSO.captura,
  async executar(ctx, a) {
    const c = contexto(ctx, true);
    const lida = lerChaveNfe(a.chave);
    if (!lida) throw new PedidoIncompleto("A chave não confere (algum número está errado). Peça para copiar de novo os 44 números.");
    const xml = await xmlDaRecebida(c.empresaId, lida.chave);
    const { fusoHorario } = await prisma.empresa.findUniqueOrThrow({ where: { id: c.empresaId }, select: { fusoHorario: true } });
    try {
      return await resultadoDoRascunho(c, await rascunhoDoXml(c, xml, fusoHorario));
    } catch (erro) {
      if (erro instanceof ErroXml) throw new PedidoIncompleto(erro.message);
      throw erro;
    }
  },
});

export const FERRAMENTAS_DE_COMPRA: Ferramenta[] = [verCompra, lancarCompra, ajustarCompra, concluirCompra, cancelarRascunho, notasNaSefaz, compraPelaChave];
