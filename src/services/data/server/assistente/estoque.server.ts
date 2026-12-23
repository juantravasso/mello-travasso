import "server-only";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { ACESSO } from "@/lib/auth/modulos";
import { diferenca } from "@/lib/erp/balanco";
import { formatarNumeroCompra } from "@/lib/compras";
import { buscarProdutos, opcoesDeProduto, rotuloDoProduto } from "@/lib/estoque/buscaProduto";
import { normalizarBusca } from "@/lib/rede/texto";
import { cancelarBalanco, criarBalanco, efetivarBalanco, gravarBalanco, obterBalanco } from "../balancoCore.server";
import { cancelarDevolucao, criarDevolucao, devolviveis, efetivarDevolucao, obterDevolucao, registrarNfeDevolucao, salvarDevolucao } from "../devolucaoCore.server";
import { destinadoAoProjeto, garantirDeposito, listarDepositos, movimentar, valorDeReferencia, type ContextoDeposito } from "../depositoCore.server";
import { avisoDeEncerrado, data, ferramenta, PedidoIncompleto, real, type ContextoFerramenta, type Ferramenta } from "./ferramentas.server";
import type { BalancoDetalhado } from "@/types/balanco";

// Estoque inteiro pela conversa: entrada, saída, transferência, destinar a um projeto, devolver do projeto, balanço
// (contagem) e devolução de compra ao fornecedor. Contar grava um rascunho (não mexe no estoque); tudo que mexe no
// estoque ou no dinheiro só com o SIM da pessoa.

const CONFIRMA = "Responda *SIM* para confirmar ou *NÃO* para cancelar.";
const quantidade = z.number().positive().max(1_000_000_000);
const nome = z.string().trim().min(1).max(120);
const arred = (v: number) => Math.round(v * 1000) / 1000;
const qtd = (v: number) => arred(v).toLocaleString("pt-BR", { maximumFractionDigits: 3 });
const dia = (d: string) => d.split("-").reverse().join("/");

function contexto(ctx: ContextoFerramenta, escrever: boolean): ContextoDeposito {
  if (escrever && ctx.somenteLeitura) {
    throw new PedidoIncompleto("A empresa está em modo somente leitura (o teste acabou): não dá para mexer no estoque. Diga isso ao usuário.");
  }
  return { empresaId: ctx.contas.empresaId, nome: ctx.contas.nome };
}

/** Produto pelo nome, SKU ou código de barras. Ambíguo ou desconhecido vira pergunta. */
export async function produtoPeloNome(empresaId: string, dito: string, { novo = false, seNovo = "Material novo entra pela compra de mercadoria ou por cadastrar_produto." }: { novo?: boolean; seNovo?: string } = {}): Promise<{ id: string; nome: string; unidade: string | null }> {
  const produtos = await prisma.produto.findMany({
    where: { empresaId, ativo: true },
    select: { id: true, nome: true, marca: true, referencia: true, sku: true, unidade: true, codigoBarras: true, codigosBarrasExtras: true, saldos: { select: { quantidade: true } } },
    take: 5000,
  });
  const { tipo, achados } = buscarProdutos(dito, produtos);
  if (tipo === "exato" || (tipo === "contem" && achados.length === 1)) return achados[0]!;
  if (tipo === "nenhum") throw new PedidoIncompleto(`Não há produto com "${dito}" no estoque. ${seNovo}`);
  const comSaldo = achados.map((p) => `${rotuloDoProduto(p)} (${qtd(p.saldos.reduce((s, x) => s + x.quantidade, 0))} ${p.unidade ?? "un"} em estoque)`);
  throw new PedidoIncompleto([`Pergunte qual produto é "${dito}", mostrando a lista exatamente assim, uma opção por linha:`, ...opcoesDeProduto(comSaldo, { novo }), `A pessoa responde a letra; use o nome sem o saldo. ${seNovo}`].join("\n"));
}

/** Depósito pelo nome; sem nome, o padrão. Só um depósito ativo? Esse mesmo. */
async function depositoPeloNome(empresaId: string, dito?: string): Promise<{ id: string; nome: string }> {
  const depositos = (await listarDepositos(empresaId)).filter((d) => d.ativo);
  if (!dito) {
    const padrao = depositos.find((d) => d.padrao);
    if (padrao) return padrao;
    return { id: await garantirDeposito(empresaId), nome: "Depósito" };
  }
  const alvo = normalizarBusca(dito);
  const achados = depositos.filter((d) => normalizarBusca(d.nome).includes(alvo) || (d.sigla && normalizarBusca(d.sigla) === alvo));
  if (achados.length === 1) return achados[0]!;
  throw new PedidoIncompleto(`Pergunte de qual depósito: ${depositos.map((d) => d.nome).join("; ")}.`);
}

export async function projetoPeloNome(empresaId: string, dito: string): Promise<{ id: string; nome: string }> {
  const obras = await prisma.obra.findMany({
    where: { empresaId, ehDeposito: false, status: { in: ["em_andamento", "pausada"] } },
    select: { id: true, nome: true },
    orderBy: { atualizadoEm: "desc" },
    take: 200,
  });
  const alvo = normalizarBusca(dito);
  const iguais = obras.filter((o) => normalizarBusca(o.nome) === alvo);
  const achadas = iguais.length > 0 ? iguais : obras.filter((o) => normalizarBusca(o.nome).includes(alvo));
  if (achadas.length === 1) return achadas[0]!;
  throw new PedidoIncompleto(`${(achadas.length === 0 && (await avisoDeEncerrado(empresaId, dito))) || `Não achei um único projeto "${dito}". `}Pergunte qual: ${(achadas.length > 1 ? achadas : obras).slice(0, 10).map((o) => o.nome).join("; ") || "nenhum projeto ativo"}.`);
}

// ---------------------------------------------------------------------------------------------------------------------
// Movimentar

const TIPOS = ["entrada", "saida", "transferencia", "destinar", "devolver"] as const;
const ROTULO: Record<(typeof TIPOS)[number], string> = {
  entrada: "Entrada no estoque",
  saida: "Saída do estoque",
  transferencia: "Transferência entre depósitos",
  destinar: "Destinar a um projeto",
  devolver: "Devolver do projeto ao depósito",
};

const dadosMovimento = z
  .object({
    tipo: z.enum(TIPOS),
    depositoId: z.string().uuid(),
    destinoId: z.string().uuid().optional(),
    obraId: z.string().uuid().optional(),
    observacao: z.string().max(500).optional(),
    linhas: z.array(z.object({ produtoId: z.string().uuid(), quantidade }).strict()).min(1).max(50),
  })
  .strict();

const movimentarEstoque = ferramenta({
  nome: "movimentar_estoque",
  descricao:
    "PROPÕE uma movimentação de estoque; o usuário confirma com SIM. tipo: entrada (achou/ganhou material, sem compra), saida (perda, consumo, retirada sem projeto), transferencia (de um depósito para outro: informe destino), destinar (tira do depósito e vira custo de um projeto: informe projeto) ou devolver (traz material de um projeto de volta ao depósito: informe projeto). Material comprado entra pela compra de mercadoria, não por aqui. Vários produtos de uma vez em itens.",
  entrada: z
    .object({
      tipo: z.enum(TIPOS),
      itens: z.array(z.object({ produto: nome.describe("Nome, SKU ou código de barras"), quantidade }).strict()).min(1).max(50),
      deposito: nome.optional().describe("Depósito de origem (ou onde entra). Sem ele, o padrão"),
      destino: nome.optional().describe("Só na transferência: depósito de destino"),
      projeto: nome.optional().describe("Só em destinar e devolver: nome do projeto"),
      observacao: z.string().trim().max(500).optional(),
    })
    .strict(),
  modulos: ACESSO.estoque,
  async executar(ctx, a) {
    const c = contexto(ctx, true);
    if (a.tipo === "transferencia" && !a.destino) throw new PedidoIncompleto("Para qual depósito vai a transferência? Pergunte.");
    if ((a.tipo === "destinar" || a.tipo === "devolver") && !a.projeto) throw new PedidoIncompleto(`${a.tipo === "destinar" ? "Para" : "De"} qual projeto? Pergunte.`);

    const deposito = await depositoPeloNome(c.empresaId, a.deposito);
    const destino = a.tipo === "transferencia" ? await depositoPeloNome(c.empresaId, a.destino) : undefined;
    if (destino && destino.id === deposito.id) throw new PedidoIncompleto("Origem e destino são o mesmo depósito. Pergunte o destino certo.");
    const projeto = a.projeto && (a.tipo === "destinar" || a.tipo === "devolver") ? await projetoPeloNome(c.empresaId, a.projeto) : undefined;

    const linhas: { produtoId: string; quantidade: number }[] = [];
    const descritas: string[] = [];
    let custoTotal = 0;
    for (const item of a.itens) {
      const produto = await produtoPeloNome(c.empresaId, item.produto, { novo: a.tipo === "entrada" });
      if (linhas.some((l) => l.produtoId === produto.id)) throw new PedidoIncompleto(`"${produto.nome}" apareceu duas vezes. Junte as quantidades.`);
      // Sai do depósito: confere o saldo antes, para o aviso vir agora e não depois do SIM.
      if (a.tipo === "saida" || a.tipo === "transferencia" || a.tipo === "destinar") {
        const saldo = await prisma.saldoEstoque.findUnique({ where: { produtoId_obraId: { produtoId: produto.id, obraId: deposito.id } }, select: { quantidade: true } });
        if ((saldo?.quantidade ?? 0) + 1e-9 < item.quantidade) {
          throw new PedidoIncompleto(`Só há ${qtd(saldo?.quantidade ?? 0)} ${produto.unidade ?? ""} de "${produto.nome}" em ${deposito.nome}. Diga isso e pergunte se quer ajustar a quantidade.`.replace("  ", " "));
        }
      }
      if (a.tipo === "devolver" && projeto) {
        // O que foi destinado ao projeto já saiu do estoque (virou custo dele): só isso pode voltar.
        const destinado = await destinadoAoProjeto(prisma, c.empresaId, produto.id, projeto.id);
        if (destinado.quantidade + 1e-9 < item.quantidade) {
          throw new PedidoIncompleto(`O projeto ${projeto.nome} só tem ${qtd(destinado.quantidade)} ${produto.unidade ?? ""} de "${produto.nome}" destinado para devolver. Pergunte a quantidade certa.`.replace("  ", " "));
        }
      }
      if (a.tipo === "destinar") custoTotal += item.quantidade * ((await valorDeReferencia(c.empresaId, produto.id))?.valor ?? 0);
      linhas.push({ produtoId: produto.id, quantidade: item.quantidade });
      descritas.push(`• ${qtd(item.quantidade)} ${produto.unidade ?? ""} ${produto.nome}`.replace("  ", " "));
    }

    const onde =
      a.tipo === "transferencia"
        ? `${deposito.nome} → ${destino!.nome}`
        : a.tipo === "destinar"
          ? `${deposito.nome} → projeto ${projeto!.nome}`
          : a.tipo === "devolver"
            ? `projeto ${projeto!.nome} → ${deposito.nome}`
            : deposito.nome;
    const resumo = [
      `${ROTULO[a.tipo]} (${onde}):`,
      ...descritas,
      ...(a.tipo === "destinar" && custoTotal > 0 ? [`Custo para o projeto: ${real(Math.round(custoTotal * 100) / 100)} (pelo último valor de compra).`] : []),
      ...(a.tipo === "entrada" ? ["Entrada sem compra: não gera conta a pagar."] : []),
      ...(a.tipo === "saida" ? ["Saída sem projeto: o material sai do estoque e não vira custo de nenhum projeto."] : []),
      ...(a.observacao ? [`Obs.: ${a.observacao}`] : []),
      "",
      CONFIRMA,
    ];
    const dados = { tipo: a.tipo, depositoId: deposito.id, destinoId: destino?.id, obraId: projeto?.id, observacao: a.observacao, linhas };
    return { proposta: { resumo: resumo.join("\n"), dados } };
  },
  async efetivar(ctx, bruto) {
    const d = dadosMovimento.parse(bruto);
    const c = contexto(ctx, true);
    const n = await movimentar(c, { tipo: d.tipo, depositoId: d.depositoId, destinoId: d.destinoId, obraId: d.obraId, observacao: d.observacao, linhas: d.linhas });
    return { texto: `Pronto! ${ROTULO[d.tipo]}: ${n} produto${n > 1 ? "s" : ""} movimentado${n > 1 ? "s" : ""}.` };
  },
});

// ---------------------------------------------------------------------------------------------------------------------
// Balanço (contagem)

function textoDoBalanco(b: BalancoDetalhado): string {
  const contadas = b.linhas.filter((l) => l.contado !== null);
  const difs = contadas.filter((l) => diferenca(l) !== 0);
  const linhas = [`*Balanço nº ${b.numero}* · ${b.depositoNome}${b.titulo ? ` · ${b.titulo}` : ""}`, `${contadas.length} produto${contadas.length === 1 ? "" : "s"} contado${contadas.length === 1 ? "" : "s"}, ${difs.length} com diferença.`];
  for (const l of difs.slice(0, 15)) {
    const d = diferenca(l)!;
    linhas.push(`• ${l.nome}: sistema ${qtd(l.sistema)}, contado ${qtd(l.contado!)} (${d > 0 ? "+" : ""}${qtd(d)}${l.unidade ? ` ${l.unidade}` : ""})`);
  }
  if (difs.length > 15) linhas.push(`… e mais ${difs.length - 15} com diferença.`);
  if (b.sobra > 0 || b.falta > 0) linhas.push(`Sobra: ${real(b.sobra)} · Falta: ${real(b.falta)}`);
  return linhas.join("\n");
}

async function balancoAberto(c: ContextoDeposito, numero?: number) {
  const r = await prisma.balanco.findFirst({
    where: { empresaId: c.empresaId, status: "rascunho", ...(numero ? { numero } : {}) },
    orderBy: { numero: "desc" },
    select: { id: true, numero: true },
  });
  if (!r) throw new PedidoIncompleto(numero ? `Não há balanço aberto com o número ${numero}.` : "Não há balanço aberto. Para começar, a pessoa diz o que contou (contar_estoque).");
  return r;
}

const numeroDoBalanco = z.number().int().positive().optional().describe("Número do balanço. Sem ele, o último aberto");

const contarEstoque = ferramenta({
  nome: "contar_estoque",
  descricao:
    "Registra a contagem física (balanço) de um depósito: cada produto com a quantidade que a pessoa CONTOU. Grava num balanço em rascunho (cria um se não houver aberto para esse depósito) e mostra as diferenças contra o sistema, sem mexer no estoque. Pode ser chamada várias vezes: cada chamada soma produtos à contagem. Sem itens, só mostra como está. O estoque só muda ao concluir_balanco.",
  entrada: z
    .object({
      deposito: nome.optional().describe("Sem ele, o padrão (ou o do balanço aberto)"),
      titulo: z.string().trim().max(80).optional().describe("Descrição do balanço, ao criar (ex.: 'Contagem de dezembro')"),
      itens: z.array(z.object({ produto: nome, contado: z.number().min(0).max(1_000_000_000) }).strict()).max(100).default([]),
    })
    .strict(),
  modulos: ACESSO.estoque,
  async executar(ctx, a) {
    const c = contexto(ctx, a.itens.length > 0);
    const deposito = await depositoPeloNome(c.empresaId, a.deposito);
    const aberto = await prisma.balanco.findFirst({ where: { empresaId: c.empresaId, status: "rascunho", depositoId: deposito.id }, orderBy: { numero: "desc" }, select: { id: true } });
    if (a.itens.length === 0) {
      if (!aberto) throw new PedidoIncompleto(`Não há balanço aberto em ${deposito.nome}. Pergunte o que a pessoa contou para começar.`);
      return { dados: { enviar_ao_usuario_exatamente: `${textoDoBalanco(await obterBalanco(c.empresaId, aberto.id))}\n\nDiga o que mais contou ou "concluir balanço" para ajustar o estoque.` } };
    }

    const novos: { produtoId: string; contado: number }[] = [];
    for (const i of a.itens) {
      const produto = await produtoPeloNome(c.empresaId, i.produto);
      if (novos.some((n) => n.produtoId === produto.id)) throw new PedidoIncompleto(`"${produto.nome}" apareceu duas vezes. Pergunte a quantidade certa.`);
      novos.push({ produtoId: produto.id, contado: i.contado });
    }
    const id = aberto?.id ?? (await criarBalanco(c, deposito.id, a.titulo || "Contagem pelo WhatsApp")).id;
    const atual = await obterBalanco(c.empresaId, id);
    const mapa = new Map(atual.linhas.map((l) => [l.produtoId, l.contado]));
    for (const n of novos) mapa.set(n.produtoId, n.contado);
    const gravado = await gravarBalanco(c, id, atual.versao, { titulo: atual.titulo, itens: [...mapa].map(([produtoId, contado]) => ({ produtoId, contado })) });
    return {
      dados: { enviar_ao_usuario_exatamente: `${textoDoBalanco(gravado)}\n\nDiga o que mais contou, ou "concluir balanço" para ajustar o estoque.` },
      registroId: id,
    };
  },
});

const dadosConclusaoBalanco = z.object({ balancoId: z.string().uuid(), versao: z.string() }).strict();

const concluirBalanco = ferramenta({
  nome: "concluir_balanco",
  descricao: "PROPÕE efetivar o balanço aberto: lança no estoque a diferença de cada produto contado (sobra entra, falta sai). Use quando a pessoa disser 'concluir balanço', 'pode ajustar o estoque'. O usuário confirma com SIM.",
  entrada: z.object({ balanco: numeroDoBalanco }).strict(),
  modulos: ACESSO.estoque,
  async executar(ctx, a) {
    const c = contexto(ctx, true);
    const { id } = await balancoAberto(c, a.balanco);
    const b = await obterBalanco(c.empresaId, id);
    if (b.contados === 0) throw new PedidoIncompleto("Nada foi contado ainda. Pergunte o que a pessoa contou.");
    const semDif = b.linhas.filter((l) => l.contado !== null && diferenca(l) === 0).length;
    const resumo = [textoDoBalanco(b), ...(semDif > 0 ? [`${semDif} conferem com o sistema.`] : []), "Produtos não contados não mudam.", "", `Ao confirmar, o estoque é ajustado. ${CONFIRMA}`];
    return { proposta: { resumo: resumo.join("\n"), dados: { balancoId: id, versao: b.versao } } };
  },
  async efetivar(ctx, bruto) {
    const d = dadosConclusaoBalanco.parse(bruto);
    const c = contexto(ctx, true);
    const b = await efetivarBalanco(c, d.balancoId, d.versao);
    return { texto: `Pronto! Balanço nº ${b.numero} efetivado em ${b.depositoNome}. Sobra: ${real(b.sobra)} · Falta: ${real(b.falta)}. O estoque foi ajustado.`, registroId: b.id };
  },
});

const cancelarBalancoFerramenta = ferramenta({
  nome: "cancelar_balanco",
  descricao: "PROPÕE cancelar o balanço aberto (a contagem é descartada, o estoque não muda). O usuário confirma com SIM.",
  entrada: z.object({ balanco: numeroDoBalanco }).strict(),
  modulos: ACESSO.estoque,
  async executar(ctx, a) {
    const c = contexto(ctx, true);
    const { id, numero } = await balancoAberto(c, a.balanco);
    const b = await obterBalanco(c.empresaId, id);
    return { proposta: { resumo: `Cancelar o balanço nº ${numero} (${b.depositoNome}, ${b.contados} contado${b.contados === 1 ? "" : "s"})? A contagem é descartada e o estoque não muda.\n${CONFIRMA}`, dados: { balancoId: id, versao: b.versao } } };
  },
  async efetivar(ctx, bruto) {
    const d = dadosConclusaoBalanco.parse(bruto);
    await cancelarBalanco(contexto(ctx, true), d.balancoId, d.versao);
    return { texto: "Balanço cancelado. O estoque não mudou.", registroId: d.balancoId };
  },
});

// ---------------------------------------------------------------------------------------------------------------------
// Devolução de compra ao fornecedor

const dadosDevolucao = z
  .object({
    compraId: z.string().uuid(),
    motivo: z.string().min(3).max(300),
    financeiro: z.enum(["abater", "receber"]),
    vencimento: data,
    itens: z.array(z.object({ compraItemId: z.string().uuid(), quantidade, valorUnitario: z.number().min(0).max(100_000_000) }).strict()).min(1).max(200),
  })
  .strict();

const maisDias = (hoje: string, dias: number) => new Date(Date.parse(`${hoje}T12:00:00Z`) + dias * 86_400_000).toISOString().slice(0, 10);

async function compraParaDevolver(empresaId: string, numero?: number, fornecedor?: string) {
  const compras = await prisma.compra.findMany({
    where: { empresaId, status: "efetivada", ...(numero ? { numero } : {}) },
    orderBy: { numero: "desc" },
    take: numero ? 1 : 200,
    select: { id: true, numero: true, fornecedorNome: true, dataCompra: true, valorTotalCentavos: true },
  });
  const alvo = fornecedor ? normalizarBusca(fornecedor) : "";
  const achadas = alvo ? compras.filter((x) => normalizarBusca(x.fornecedorNome).includes(alvo)) : compras;
  if (achadas.length === 1) return achadas[0]!;
  if (achadas.length === 0) throw new PedidoIncompleto(numero ? `Não há compra efetivada com o número ${numero}.` : `Não achei compra efetivada${fornecedor ? ` do fornecedor "${fornecedor}"` : ""}. Pergunte o número ou o fornecedor.`);
  const lista = achadas.slice(0, 6).map((x) => `${formatarNumeroCompra(x.numero)} · ${x.fornecedorNome} · ${dia(x.dataCompra)} · ${real(Number(x.valorTotalCentavos) / 100)}`);
  throw new PedidoIncompleto(`Há ${achadas.length} compras possíveis. Pergunte qual (pelo número): ${lista.join("; ")}.`);
}

const devolverCompra = ferramenta({
  nome: "devolver_compra",
  descricao:
    "PROPÕE devolver mercadoria de uma compra efetivada ao fornecedor: o material sai do depósito e o dinheiro é acertado (abate as parcelas em aberto da compra, ou vira conta a receber do fornecedor). Informe o número da compra ou o fornecedor; itens com quantidade, ou nenhum para devolver tudo que resta; motivo é obrigatório. O usuário confirma com SIM.",
  entrada: z
    .object({
      compra: z.number().int().positive().optional().describe("Número da compra"),
      fornecedor: nome.optional().describe("Nome do fornecedor, se não souber o número"),
      itens: z.array(z.object({ produto: nome, quantidade }).strict()).max(100).default([]).describe("Vazio = devolver tudo o que resta da compra"),
      motivo: z.string().trim().min(3).max(300).describe("Por que está devolvendo (defeito, errado, excesso…)"),
      financeiro: z.enum(["abater", "receber"]).default("abater").describe("abater: desconta das parcelas em aberto (o que passar vira conta a receber); receber: tudo vira conta a receber do fornecedor"),
      vencimento: data.optional().describe("Vencimento da conta a receber, se houver. Sem ele, 30 dias"),
    })
    .strict()
    .refine((a) => a.compra || a.fornecedor, "informe o número da compra ou o fornecedor"),
  modulos: ACESSO.captura,
  async executar(ctx, a) {
    const c = contexto(ctx, true);
    const compra = await compraParaDevolver(c.empresaId, a.compra, a.fornecedor);
    const disponiveis = (await devolviveis(c.empresaId, compra.id)).filter((i) => i.disponivel > 0);
    if (disponiveis.length === 0) throw new PedidoIncompleto("Tudo desta compra já foi devolvido (ou ela não tem itens ligados a produto). Diga isso.");

    const itens: z.infer<typeof dadosDevolucao>["itens"] = [];
    const descritos: string[] = [];
    let total = 0;
    const escolhidos = a.itens.length === 0 ? disponiveis.map((i) => ({ item: i, quantidade: i.disponivel })) : [];
    for (const pedido of a.itens) {
      const alvo = normalizarBusca(pedido.produto);
      const palavras = alvo.split(" ").filter(Boolean);
      const cand = disponiveis.filter((i) => normalizarBusca(i.descricao) === alvo);
      const achados = cand.length > 0 ? cand : disponiveis.filter((i) => palavras.every((w) => normalizarBusca(i.descricao).includes(w)));
      if (achados.length !== 1) throw new PedidoIncompleto(`${achados.length === 0 ? `A compra não tem "${pedido.produto}" para devolver` : `Mais de um item combina com "${pedido.produto}"`}. Itens que ainda dá para devolver: ${disponiveis.map((i) => `${i.descricao} (${qtd(i.disponivel)})`).join("; ")}.`);
      const item = achados[0]!;
      if (pedido.quantidade > item.disponivel + 1e-9) throw new PedidoIncompleto(`Só restam ${qtd(item.disponivel)} de "${item.descricao}" para devolver. Pergunte a quantidade.`);
      escolhidos.push({ item, quantidade: pedido.quantidade });
    }
    for (const { item, quantidade: q } of escolhidos) {
      itens.push({ compraItemId: item.compraItemId, quantidade: q, valorUnitario: item.valorUnitario });
      const sub = Math.round(q * item.valorUnitario * 100) / 100;
      total += sub;
      descritos.push(`• ${qtd(q)} ${item.unidade ?? ""} ${item.descricao} · ${real(sub)}`.replace("  ", " "));
    }
    const vencimento = a.vencimento ?? maisDias(ctx.hoje, 30);
    const regra =
      a.financeiro === "abater"
        ? "O valor é abatido das parcelas em aberto desta compra; se passar do que está em aberto, a diferença vira conta a receber do fornecedor."
        : `Vira conta a receber do fornecedor, vencimento ${dia(vencimento)}.`;
    const resumo = [
      `Devolver ao fornecedor ${compra.fornecedorNome} (compra ${formatarNumeroCompra(compra.numero)}):`,
      ...descritos,
      `Total: ${real(Math.round(total * 100) / 100)}`,
      `Motivo: ${a.motivo}`,
      regra + (a.financeiro === "abater" ? ` (Se sobrar, vence em ${dia(vencimento)}.)` : ""),
      "O material sai do depósito.",
      "",
      CONFIRMA,
    ];
    return { proposta: { resumo: resumo.join("\n"), dados: { compraId: compra.id, motivo: a.motivo, financeiro: a.financeiro, vencimento, itens } } };
  },
  async efetivar(ctx, bruto) {
    const d = dadosDevolucao.parse(bruto);
    const c = contexto(ctx, true);
    const { id, nova } = await (async () => {
      const antes = await prisma.devolucaoCompra.findFirst({ where: { empresaId: c.empresaId, compraId: d.compraId, status: "rascunho" }, select: { id: true } });
      const criada = await criarDevolucao(c, d.compraId);
      return { id: criada.id, nova: !antes };
    })();
    try {
      const rascunho = await obterDevolucao(c, id);
      await salvarDevolucao(c, id, { depositoId: rascunho.depositoId, motivo: d.motivo, itens: d.itens });
      const feita = await efetivarDevolucao(c, { id, financeiro: d.financeiro, vencimento: d.vencimento });
      const acertos = feita.ajustes.length > 0 ? `\n${feita.ajustes.map((x) => `• ${x}`).join("\n")}` : "";
      return {
        texto: `Pronto! Devolução nº ${feita.numero} registrada: ${real(feita.total)} para ${feita.fornecedorNome}. O material saiu do depósito.${acertos}\nSe emitir a NF-e de devolução, me mande a chave de 44 números que eu anoto.`,
        registroId: id,
      };
    } catch (erro) {
      // Rascunho que nasceu agora e não deu certo não fica esperando no sistema.
      if (nova) await cancelarDevolucao(c, id).catch(() => undefined);
      throw erro;
    }
  },
});

const dadosNfe = z.object({ devolucaoId: z.string().uuid(), chave: z.string().min(44).max(60) }).strict();

const registrarNfeDaDevolucao = ferramenta({
  nome: "registrar_nfe_devolucao",
  descricao: "PROPÕE anotar a chave de acesso (44 números) da NF-e de devolução emitida fora do Elo numa devolução já efetivada. Sem número da devolução, a última. O usuário confirma com SIM.",
  entrada: z.object({ devolucao: z.number().int().positive().optional(), chave: z.string().trim().min(44).max(60).describe("Os 44 números do DANFE, exatamente como a pessoa mandou") }).strict(),
  modulos: ACESSO.captura,
  async executar(ctx, a) {
    const c = contexto(ctx, true);
    const d = await prisma.devolucaoCompra.findFirst({
      where: { empresaId: c.empresaId, status: "efetivada", ...(a.devolucao ? { numero: a.devolucao } : {}) },
      orderBy: { numero: "desc" },
      select: { id: true, numero: true, compra: { select: { fornecedorNome: true } } },
    });
    if (!d) throw new PedidoIncompleto("Não há devolução efetivada para anotar a nota. Diga isso.");
    return {
      proposta: {
        resumo: `Anotar a NF-e de devolução na devolução nº ${d.numero} (${d.compra.fornecedorNome})?\nChave: ${a.chave}\n${CONFIRMA}`,
        dados: { devolucaoId: d.id, chave: a.chave },
      },
    };
  },
  async efetivar(ctx, bruto) {
    const d = dadosNfe.parse(bruto);
    const feita = await registrarNfeDevolucao(contexto(ctx, true), d.devolucaoId, d.chave);
    return { texto: `Pronto! Nota anotada na devolução nº ${feita.numero}.`, registroId: d.devolucaoId };
  },
});

export const FERRAMENTAS_DE_ESTOQUE: Ferramenta[] = [movimentarEstoque, contarEstoque, concluirBalanco, cancelarBalancoFerramenta, devolverCompra, registrarNfeDaDevolucao] as unknown as Ferramenta[];
