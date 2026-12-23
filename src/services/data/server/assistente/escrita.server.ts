import "server-only";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { ACESSO, temAlgumModulo, type ModuloChave } from "@/lib/auth/modulos";
import { categoriasPagar, categoriasReceber, formasPagamento, rotulosFormaPagamento } from "@/lib/categorias";
import { planoDaEmpresa } from "../planoContas.server";
import { lerBoleto } from "@/lib/boleto";
import { parcelasSugeridas } from "@/lib/erp/orcamento";
import { calcularBaixa } from "@/lib/erp/baixa";
import { escalarRateios, ratearConta } from "@/lib/estoque/rateio";
import type { ContaFinanceira, TipoConta } from "@/types";
import * as contas from "../contasCore.server";
import { avisoDeEncerrado, citar, contaBancariaPeloNome, contaPelaRef, data, ferramenta, PedidoIncompleto, real, type ContextoFerramenta, type Ferramenta } from "./ferramentas.server";
import { paraCentavos } from "@/lib/centavos";

// Ferramentas de ESCRITA do assistente. Nenhuma grava ao ser chamada pela IA: `executar` valida tudo (acesso, projeto,
// conta em aberto, duplicidade) e devolve uma proposta com o texto que a pessoa confirma com SIM. Só a confirmação,
// conferida pelo sistema (assistenteCore), chama `efetivar`, que grava pelo MESMO núcleo do site (contasCore).

const ESCREVER: Record<TipoConta, readonly ModuloChave[]> = { pagar: ACESSO.contasPagarEscrever, receber: ACESSO.contasReceberEscrever };
const ESCREVER_CONTAS = [...ACESSO.contasPagarEscrever, ...ACESSO.contasReceberEscrever] as const;
const CATEGORIAS = [...categoriasPagar, ...categoriasReceber] as [string, ...string[]];
const FORMAS = formasPagamento as [string, ...string[]];

const dataBr = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}`;
const semAcento = (t: string) =>
  t
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .trim();

function exigirEscrita(ctx: ContextoFerramenta, tipo: TipoConta): void {
  if (ctx.somenteLeitura) {
    throw new PedidoIncompleto("A empresa está em modo somente leitura (o teste acabou): não dá para lançar nem alterar nada. Explique isso ao usuário e diga que as consultas continuam valendo.");
  }
  if (!temAlgumModulo(ctx.contas, ESCREVER[tipo])) {
    throw new PedidoIncompleto(`Este usuário não tem permissão para lançar ou alterar contas a ${tipo}. Diga isso ao usuário.`);
  }
}

/**
 * Projeto do lançamento. Pelo nome dito (ambíguo ou desconhecido vira pergunta, com as opções). Sem nome: despesa (a pagar)
 * fica SEM projeto, porque nem todo gasto é de projeto (combustível, aluguel do escritório); conta a receber precisa de um
 * (o único ativo, ou pergunta).
 */
async function resolverProjeto(ctx: ContextoFerramenta, nome: string | undefined, tipo: TipoConta): Promise<{ id: string; nome: string } | null> {
  const obras = await prisma.obra.findMany({
    where: { empresaId: ctx.contas.empresaId, OR: [{ ehDeposito: false, status: { in: ["em_andamento", "pausada"] } }, ...(tipo === "pagar" ? [{ ehDeposito: true }] : [])] },
    orderBy: { atualizadoEm: "desc" },
    select: { id: true, nome: true, ehDeposito: true },
    take: 200,
  });
  const projetos = obras.filter((o) => !o.ehDeposito);
  const opcoes = (lista: typeof obras) => lista.slice(0, 10).map((o) => o.nome).join("; ");
  if (nome) {
    const n = semAcento(nome);
    const achados = obras.filter((o) => semAcento(o.nome) === n);
    const parecidos = achados.length > 0 ? achados : obras.filter((o) => semAcento(o.nome).includes(n) || n.includes(semAcento(o.nome)));
    if (parecidos.length === 1) return { id: parecidos[0].id, nome: parecidos[0].nome };
    if (parecidos.length > 1) throw new PedidoIncompleto(`Mais de um projeto combina com "${nome}". Pergunte qual: ${opcoes(parecidos)}.`);
    throw new PedidoIncompleto(`${(await avisoDeEncerrado(ctx.contas.empresaId, nome)) || `Nenhum projeto ativo chamado "${nome}". `}Pergunte qual destes: ${opcoes(obras)}.`);
  }
  if (tipo === "pagar") return null;
  if (projetos.length === 1 && (tipo === "receber" || obras.length === 1)) return { id: projetos[0].id, nome: projetos[0].nome };
  if (obras.length === 0 || (tipo === "receber" && projetos.length === 0)) {
    throw new PedidoIncompleto("A empresa não tem projeto ativo, e conta a receber precisa de um. Ofereça criar o projeto agora (criar_projeto).");
  }
  throw new PedidoIncompleto(`Pergunte ao usuário em qual projeto lançar. Opções: ${opcoes(obras)}.`);
}

const divisaoPedida = z
  .array(z.object({ projeto: z.string().trim().min(1).max(120), valor: z.number().positive().max(100_000_000).optional() }).strict())
  .min(2)
  .max(20)
  .optional()
  .describe("Despesa dividida entre projetos. Sem valores, divide por igual; com valores, eles somam o total.");
const partesGravadas = z.array(z.object({ obraId: z.string().uuid(), valor: z.number().positive() }).strict()).min(2).max(20);

/** Os projetos ditos e quanto vai para cada um: por igual, ou os valores informados (que precisam fechar o total). */
async function resolverDivisao(ctx: ContextoFerramenta, pedido: { projeto: string; valor?: number }[], total: number) {
  const projetos: { id: string; nome: string }[] = [];
  for (const d of pedido) projetos.push((await resolverProjeto(ctx, d.projeto, "pagar"))!);
  if (new Set(projetos.map((p) => p.id)).size !== projetos.length) throw new PedidoIncompleto("O mesmo projeto apareceu duas vezes na divisão. Confirme com o usuário.");
  const semValor = pedido.filter((d) => d.valor === undefined).length;
  let valores: number[];
  if (semValor === pedido.length) {
    valores = ratearConta(projetos.map((p) => ({ obraId: p.id, valorTotal: 1 })), total).map((r) => r.valor);
  } else {
    const soma = pedido.reduce((s, d) => s + (d.valor ?? 0), 0);
    if (semValor > 0 || paraCentavos(soma) !== paraCentavos(total)) {
      throw new PedidoIncompleto(`A divisão precisa somar ${real(total)}. Pergunte quanto vai para cada projeto.`);
    }
    valores = pedido.map((d) => d.valor!);
  }
  return projetos.map((p, i) => ({ obraId: p.id, nome: p.nome, valor: valores[i]! }));
}

/** Conta da conversa pela ref, em aberto e de um tipo que a pessoa pode alterar. */
async function contaAbertaPelaRef(ctx: ContextoFerramenta, ref: string): Promise<ContaFinanceira> {
  const conta = await contaPelaRef(ctx.contas, ref);
  if (!conta) throw new PedidoIncompleto("Conta não encontrada com essa ref. Procure de novo com listar_contas.");
  exigirEscrita(ctx, conta.tipo);
  if (conta.status !== "em_aberto") {
    throw new PedidoIncompleto(`Essa conta já está ${conta.status === "baixada" ? (conta.tipo === "pagar" ? "paga" : "recebida") : "cancelada"}; não dá para alterar. Diga isso ao usuário.`);
  }
  return conta;
}

/** Palavras que não identificam uma conta (não contam para o aviso de duplicidade). */
const PALAVRAS_COMUNS = new Set(["cliente", "conta", "servico", "pagamento", "compra", "referente", "nota", "fiscal", "informado"]);

const linhaConta = (c: ContaFinanceira) => `${c.favorecidoOuCliente} · ${c.descricao} · ${real(c.valor)} · vence ${dataBr(c.dataVencimento)}`;
const CONFIRMA = "Responda *SIM* para confirmar ou *NÃO* para cancelar.";

// ---------------------------------------------------------------------------------------------------------------------

const dadosLancamento = z
  .object({
    tipo: z.enum(["pagar", "receber"]),
    valor: z.number().positive(),
    favorecido: z.string().min(1).max(200),
    descricao: z.string().min(1).max(500),
    vencimento: data,
    obraId: z.string().uuid().optional(),
    categoria: z.string().max(100).optional(),
    formaPagamento: z.string().max(100).optional(),
    pagoEm: data.optional(),
    observacao: z.string().max(500).optional(),
    parcelas: z.array(z.object({ valor: z.number().positive(), dataVencimento: data }).strict()).min(2).max(60).optional(),
    divisao: partesGravadas.optional(),
  })
  .strict();

/** Despesas fixas da empresa: nunca pertencem a um projeto, então não se pergunta. O resto (gasolina, material, frete, ferramenta...) pode ser de um projeto. */
const DESPESAS_FIXAS = new Set(["aluguel", "pro_labore", "energia_agua", "telefone_internet", "contador", "sistemas", "marketing", "impostos", "tarifas_bancarias", "juros_multas", "emprestimos", "distribuicao_lucros"]);

/** Antes de propor uma despesa sem projeto: se a empresa tem projeto ativo, a pessoa diz qual ou que é despesa geral. */
async function perguntarProjeto(ctx: ContextoFerramenta): Promise<void> {
  const obras = await prisma.obra.findMany({ where: { empresaId: ctx.contas.empresaId, ehDeposito: false, status: { in: ["em_andamento", "pausada"] } }, select: { nome: true }, orderBy: { atualizadoEm: "desc" }, take: 8 });
  if (obras.length === 0) return;
  throw new PedidoIncompleto(`Pergunte ao usuário se essa despesa é de algum projeto ou despesa geral da empresa. Projetos: ${obras.map((o) => o.nome).join("; ")}. Se ele disser que é geral, chame lancar_conta de novo com despesa_geral true; se disser um projeto, passe em projeto.`);
}

const lancarConta = ferramenta({
  nome: "lancar_conta",
  descricao:
    "PROPÕE lançar uma conta nova: a pagar (despesa, gasto, boleto) ou a receber (entrada, serviço prestado, venda). Não grava: o sistema mostra o resumo e o usuário confirma com SIM. " +
    "Antes de usar para algo que o usuário diz que já pagou, procure a conta existente com listar_contas (busca) e prefira dar_baixa. " +
    "Precisa de valor e favorecido/cliente; para conta em aberto, também do vencimento (pergunte se faltar). Projeto: o nome que o usuário disser; se o sistema pedir, pergunte. " +
    "Boleto: passe a linha digitável ou o código de barras em codigo_boleto, exatamente como o usuário mandou; valor e vencimento saem do código (não precisa informar).",
  entrada: z
    .object({
      tipo: z.enum(["pagar", "receber"]),
      valor: z.number().positive().max(100_000_000).optional().describe("Em reais, ex.: 150 ou 1234.56. Obrigatório, exceto com codigo_boleto que traga o valor."),
      favorecido: z.string().trim().min(1).max(200).describe("Quem recebe (a pagar) ou quem paga (a receber), ex.: Vivo, Cliente Silva"),
      descricao: z.string().trim().min(1).max(300).describe("Do que se trata, curto, ex.: Internet do escritório"),
      vencimento: data.optional().describe("aaaa-mm-dd. Obrigatório se ainda não foi pago/recebido."),
      ja_pago: z.boolean().default(false).describe("true se o usuário disse que já pagou/recebeu"),
      pago_em: data.optional().describe("aaaa-mm-dd do pagamento/recebimento; padrão hoje"),
      projeto: z.string().trim().min(1).max(120).optional().describe("Nome do projeto/obra dito pelo usuário"),
      despesa_geral: z.boolean().default(false).describe("true SÓ quando o usuário disser que a despesa não é de nenhum projeto (geral, da empresa), em resposta à pergunta do sistema"),
      categoria: z.enum(CATEGORIAS).optional().describe(`A pagar: ${categoriasPagar.join(", ")}. A receber: ${categoriasReceber.join(", ")}.`),
      forma_pagamento: z.enum(FORMAS).optional(),
      codigo_boleto: z.string().trim().min(44).max(80).optional().describe("Linha digitável ou código de barras do boleto, como o usuário mandou"),
      parcelas: z.number().int().min(2).max(60).optional().describe("Parcelado em N vezes: 'valor' é o TOTAL e 'vencimento' é o da primeira (mensais)"),
      divisao: divisaoPedida,
    })
    .strict(),
  modulos: ESCREVER_CONTAS,
  async executar(ctx, pedido) {
    exigirEscrita(ctx, pedido.tipo);
    // Sem categoria o lançamento ficaria fora das linhas do DRE: usa a geral, que aparece no resumo para a pessoa corrigir.
    const a = { ...pedido, categoria: pedido.categoria ?? (pedido.tipo === "pagar" ? "outros_custos_despesas" : "obras") };
    let valor = a.valor;
    let vencimentoDoBoleto: string | undefined;
    let linhaBoleto: string | undefined;
    if (a.codigo_boleto) {
      const b = lerBoleto(a.codigo_boleto, ctx.hoje);
      if (b === "digito") throw new PedidoIncompleto("O código do boleto não confere (algum número está errado). Peça ao usuário para copiar de novo a linha digitável.");
      if (b === "formato") throw new PedidoIncompleto("Isso não é uma linha digitável nem um código de barras de boleto completo. Peça ao usuário para copiar de novo.");
      linhaBoleto = b.linhaDigitavel;
      vencimentoDoBoleto = b.vencimento ?? undefined;
      // O valor do código vale mais que o digitado: é conferido pelos dígitos verificadores.
      if (b.valor !== null) valor = b.valor;
      else if (valor === undefined) throw new PedidoIncompleto("Esse boleto não traz o valor no código. Pergunte o valor ao usuário.");
      const mesmo = await prisma.contaFinanceira.findFirst({
        where: { empresaId: ctx.contas.empresaId, status: { not: "cancelada" }, observacao: { contains: b.linhaDigitavel } },
        select: { favorecidoOuCliente: true, status: true },
      });
      if (mesmo) throw new PedidoIncompleto(`Esse boleto já foi lançado (${mesmo.favorecidoOuCliente}, ${mesmo.status === "baixada" ? "já pago" : "em aberto"}). Diga isso ao usuário; se ele quiser dar baixa, procure com listar_contas.`);
    }
    if (valor === undefined) throw new PedidoIncompleto("Falta o valor. Pergunte ao usuário.");
    if (a.categoria && !(a.tipo === "pagar" ? (categoriasPagar as string[]) : (categoriasReceber as string[])).includes(a.categoria)) {
      throw new PedidoIncompleto(`Categoria ${a.categoria} não vale para conta a ${a.tipo}. Use: ${(a.tipo === "pagar" ? categoriasPagar : categoriasReceber).join(", ")}.`);
    }
    // O nome e a situação da categoria são os do plano de contas da empresa.
    const contaDoPlano = a.categoria ? (await planoDaEmpresa(ctx.contas.empresaId, a.tipo)).find((c) => c.chave === a.categoria) : undefined;
    if (contaDoPlano && !contaDoPlano.ativo) throw new PedidoIncompleto(`A categoria "${contaDoPlano.nome}" está desativada nesta empresa. Pergunte qual usar.`);
    const vencimentoPedido = a.vencimento ?? vencimentoDoBoleto;
    if (!a.ja_pago && !vencimentoPedido) throw new PedidoIncompleto("Falta a data de vencimento. Pergunte ao usuário.");
    const pagoEm = a.ja_pago ? (a.pago_em ?? ctx.hoje) : undefined;
    if (pagoEm && pagoEm > ctx.hoje) throw new PedidoIncompleto("A data do pagamento não pode ser no futuro. Confirme com o usuário.");
    const vencimento = vencimentoPedido ?? pagoEm ?? ctx.hoje;
    if (a.divisao && a.tipo !== "pagar") throw new PedidoIncompleto("Só despesas podem ser divididas entre projetos.");
    if (a.parcelas && linhaBoleto) throw new PedidoIncompleto("Um boleto é uma parcela só. Pergunte se quer lançar este boleto sozinho.");
    const divisao = a.divisao ? await resolverDivisao(ctx, a.divisao, valor) : null;
    if (!divisao && a.tipo === "pagar" && !a.projeto && !a.despesa_geral && !(a.categoria && DESPESAS_FIXAS.has(a.categoria))) await perguntarProjeto(ctx);
    const projeto = divisao ? null : await resolverProjeto(ctx, a.projeto, a.tipo);
    const parcelas = a.parcelas ? parcelasSugeridas(valor, a.parcelas, vencimento) : null;

    // Duplicidade: mesmo tipo, valor e vencimento ainda valendo, e nome parecido (favorecido ou descrição). Não bloqueia
    // (pode ser legítimo), mas avisa no resumo.
    const mesmasDatas = await prisma.contaFinanceira.findMany({
      where: { empresaId: ctx.contas.empresaId, tipo: a.tipo, valorCentavos: paraCentavos(valor), dataVencimento: vencimento, status: { not: "cancelada" } },
      select: { favorecidoOuCliente: true, descricao: true },
      take: 20,
    });
    const palavras = (t: string) => new Set(semAcento(t).split(/[^a-z0-9]+/).filter((p) => p.length >= 4 && !PALAVRAS_COMUNS.has(p)));
    const doPedido = palavras(`${a.favorecido} ${a.descricao}`);
    const parecida = mesmasDatas.find((c) => [...palavras(`${c.favorecidoOuCliente} ${c.descricao}`)].some((p) => doPedido.has(p)));

    const forma = a.forma_pagamento ?? (linhaBoleto ? "boleto" : undefined);
    const ajusteDaForma = forma ? await prisma.configuracaoFormaPagamento.findUnique({ where: { empresaId_chave: { empresaId: ctx.contas.empresaId, chave: forma } } }) : null;
    if (a.forma_pagamento && ajusteDaForma?.ativo === false) throw new PedidoIncompleto("Essa forma de pagamento está desativada nesta empresa. Pergunte qual usar.");
    const linhas = [
      `Vou lançar uma conta a ${a.tipo === "pagar" ? "pagar" : "receber"}:`,
      `• ${a.tipo === "pagar" ? "Favorecido" : "Cliente"}: ${a.favorecido}`,
      `• Descrição: ${a.descricao}`,
      `• Valor: ${real(valor)}`,
      ...(parcelas ? [`• ${parcelas.length} parcelas:`, ...parcelas.map((x, i) => `   ${i + 1}. ${real(x.valor)} em ${dataBr(x.dataVencimento)}`)] : [`• Vencimento: ${dataBr(vencimento)}`]),
      ...(divisao ? ["• Dividido entre projetos:", ...divisao.map((d) => `   ${d.nome}: ${real(d.valor)}`)] : [`• Projeto: ${projeto ? projeto.nome : "nenhum (despesa geral)"}`]),
      ...(a.categoria ? [`• Categoria: ${contaDoPlano?.nome ?? a.categoria}`] : []),
      ...(forma ? [`• Forma: ${ajusteDaForma?.nome ?? (rotulosFormaPagamento as Record<string, string>)[forma]}`] : []),
      ...(linhaBoleto ? [`• Boleto: ${linhaBoleto}`] : []),
      `• Situação: ${pagoEm ? `${parcelas ? "1ª parcela já" : "já"} ${a.tipo === "pagar" ? "paga" : "recebida"} em ${dataBr(pagoEm)}` : "em aberto"}`,
      ...(parecida ? ["", `Atenção: já existe uma conta com o mesmo valor e vencimento (${parecida.favorecidoOuCliente} · ${parecida.descricao}). Confira se não é a mesma.`] : []),
      "",
      CONFIRMA,
    ];
    const dados: z.infer<typeof dadosLancamento> = {
      tipo: a.tipo,
      valor: Math.round(valor * 100) / 100,
      favorecido: a.favorecido,
      descricao: a.descricao,
      vencimento,
      obraId: projeto?.id,
      parcelas: parcelas ?? undefined,
      divisao: divisao?.map(({ obraId, valor: parte }) => ({ obraId, valor: parte })),
      categoria: a.categoria,
      formaPagamento: forma,
      pagoEm,
      observacao: linhaBoleto ? `Linha digitável: ${linhaBoleto}` : undefined,
    };
    return { proposta: { resumo: linhas.join("\n"), dados } };
  },
  async efetivar(ctx, bruto) {
    const d = dadosLancamento.parse(bruto);
    const partes = d.parcelas ?? [{ valor: d.valor, dataVencimento: d.vencimento }];
    const parcelamentoId = d.parcelas ? crypto.randomUUID() : undefined;
    const criadas: ContaFinanceira[] = [];
    for (const [i, parte] of partes.entries()) {
      let conta = await contas.criarConta(ctx.contas, {
        tipo: d.tipo,
        obraId: d.divisao ? d.divisao[0]!.obraId : d.obraId,
        valor: parte.valor,
        dataLancamento: ctx.hoje,
        dataVencimento: parte.dataVencimento,
        favorecidoOuCliente: d.favorecido,
        descricao: d.parcelas ? `${d.descricao} (parcela ${i + 1}/${partes.length})` : d.descricao,
        categoria: d.categoria,
        // Dividida: a forma entra depois da divisão, porque uma forma com baixa automática fecharia a conta antes dela.
        formaPagamento: d.divisao ? undefined : d.formaPagamento,
        observacao: ["Lançada pelo assistente do WhatsApp.", d.observacao].filter(Boolean).join("\n"),
        comprovanteUrl: "",
        origemNotaFiscal: false,
        precisaCompletarCadastro: false,
        ...(parcelamentoId ? { parcelamentoId, parcela: { numero: i + 1, totalParcelas: partes.length } } : {}),
      });
      // Cada parcela leva a mesma proporção entre os projetos.
      if (d.divisao) {
        conta = await contas.definirRateio(ctx.contas, conta.id, escalarRateios(d.divisao, parte.valor));
        if (d.formaPagamento) conta = await contas.atualizarConta(ctx.contas, conta.id, { formaPagamento: d.formaPagamento });
      }
      criadas.push(conta);
    }
    const primeira = criadas[0]!;
    const final = d.pagoEm && primeira.status === "em_aberto" ? await contas.baixarConta(ctx.contas, { contaId: primeira.id, dataBaixa: d.pagoEm }) : primeira;
    const situacao = d.parcelas
      ? `${partes.length} parcelas${final.status === "baixada" ? ", a primeira já paga" : ""}`
      : final.status === "baixada"
        ? final.tipo === "pagar" ? "já paga" : "já recebida"
        : `vence ${dataBr(final.dataVencimento)}`;
    return {
      texto: `Pronto! Conta a ${final.tipo} lançada: ${final.favorecidoOuCliente} · ${real(d.valor)} · ${situacao}.`,
      registroId: final.id,
    };
  },
});

// ---------------------------------------------------------------------------------------------------------------------

const ref = z.string().trim().regex(/^[0-9a-f]{8}$/i, "ref de 8 caracteres de uma conta citada");
const dinheiro = z.number().min(0).max(100_000_000).optional();
const dadosBaixa = z
  .object({
    contaId: z.string().uuid(),
    dataBaixa: data,
    valorAberto: z.number(),
    valor: z.number().positive().optional(),
    juros: z.number().optional(),
    multa: z.number().optional(),
    desconto: z.number().optional(),
    contaBancariaId: z.string().uuid().optional(),
    formaPagamento: z.string().optional(),
    novoVencimento: data.optional(),
  })
  .strict();

const darBaixa = ferramenta({
  nome: "dar_baixa",
  descricao:
    "PROPÕE marcar uma conta EM ABERTO como paga (a pagar) ou recebida (a receber), pela ref devolvida por listar_contas/detalhar_conta. Não grava: o usuário confirma com SIM. " +
    "Use quando o usuário diz que pagou/recebeu uma conta que existe. Se houver mais de uma conta parecida, pergunte qual antes.",
  entrada: z
    .object({
      ref,
      data: data.optional().describe("aaaa-mm-dd do pagamento/recebimento; padrão hoje"),
      valor_pago: z.number().positive().max(100_000_000).optional().describe("Só quando pagou uma PARTE: quanto do valor da conta foi pago (sem juros)"),
      juros: dinheiro,
      multa: dinheiro,
      desconto: dinheiro,
      conta_bancaria: z.string().trim().min(1).max(100).optional(),
      forma_pagamento: z.enum(FORMAS).optional(),
      vencimento_do_restante: data.optional().describe("Novo vencimento do que sobrou, no pagamento parcial"),
    })
    .strict(),
  modulos: ESCREVER_CONTAS,
  async executar(ctx, a) {
    const conta = await contaAbertaPelaRef(ctx, a.ref);
    const dataBaixa = a.data ?? ctx.hoje;
    if (dataBaixa > ctx.hoje) throw new PedidoIncompleto("A data do pagamento não pode ser no futuro. Confirme com o usuário.");
    const centavos = (v: number | undefined) => Math.round((v ?? 0) * 100);
    const calculo = calcularBaixa({
      aberto: centavos(conta.valor),
      principal: a.valor_pago === undefined ? centavos(conta.valor) : centavos(a.valor_pago),
      juros: centavos(a.juros),
      multa: centavos(a.multa),
      desconto: centavos(a.desconto),
      partes: [],
    });
    if (!calculo.ok) throw new PedidoIncompleto(calculo.erro);
    const banco = a.conta_bancaria ? await contaBancariaPeloNome(ctx.contas.empresaId, a.conta_bancaria) : null;
    const verbo = conta.tipo === "pagar" ? "paga" : "recebida";
    const resumo = [
      `Vou marcar como ${calculo.restante > 0 ? "parcialmente " : ""}${verbo} em ${dataBr(dataBaixa)}:`,
      `• ${linhaConta(conta)}`,
      ...(a.juros ? [`• Juros: ${real(a.juros)}`] : []),
      ...(a.multa ? [`• Multa: ${real(a.multa)}`] : []),
      ...(a.desconto ? [`• Desconto: ${real(a.desconto)}`] : []),
      ...(a.juros || a.multa || a.desconto || calculo.restante > 0 ? [`• Total ${conta.tipo === "pagar" ? "pago" : "recebido"}: ${real(calculo.total / 100)}`] : []),
      ...(calculo.restante > 0 ? [`• Fica em aberto: ${real(calculo.restante / 100)}${a.vencimento_do_restante ? `, vence ${dataBr(a.vencimento_do_restante)}` : ""}`] : []),
      ...(banco ? [`• Conta: ${banco.nome}`] : []),
      "",
      CONFIRMA,
    ].join("\n");
    const dados: z.infer<typeof dadosBaixa> = {
      contaId: conta.id,
      dataBaixa,
      valorAberto: conta.valor,
      valor: a.valor_pago,
      juros: a.juros,
      multa: a.multa,
      desconto: a.desconto,
      contaBancariaId: banco?.id,
      formaPagamento: a.forma_pagamento,
      novoVencimento: a.vencimento_do_restante,
    };
    return { proposta: { resumo, dados }, citadas: [citar(conta)] };
  },
  async efetivar(ctx, bruto) {
    const { valorAberto, ...d } = dadosBaixa.parse(bruto);
    // Confere de novo: entre a proposta e o SIM alguém pode ter baixado, cancelado ou mudado o valor pelo app.
    const atual = await contas.obterContaPorId(ctx.contas, d.contaId);
    if (!atual) throw new Error("Conta não encontrada.");
    if (atual.status !== "em_aberto" || atual.valor !== valorAberto) throw new Error("Essa conta não está mais como no resumo (alguém já mexeu nela). Peça de novo.");
    const conta = await contas.baixarConta(ctx.contas, d);
    const feito = conta.tipo === "pagar" ? "paga" : "recebida";
    const texto =
      conta.status === "em_aberto"
        ? `Pronto! Registrei o pagamento parcial de ${conta.favorecidoOuCliente}. Ficam ${real(conta.valor)} em aberto, vencendo ${dataBr(conta.dataVencimento)}.`
        : `Pronto! ${conta.favorecidoOuCliente} · ${real(conta.valor)} marcada como ${feito} em ${dataBr(d.dataBaixa)}.`;
    return { texto, registroId: conta.id };
  },
});

// ---------------------------------------------------------------------------------------------------------------------

const dadosAlteracao = z
  .object({
    contaId: z.string().uuid(),
    campos: z
      .object({
        dataVencimento: data.optional(),
        valor: z.number().positive().optional(),
        descricao: z.string().min(1).max(500).optional(),
        favorecidoOuCliente: z.string().min(1).max(200).optional(),
        categoria: z.string().max(100).optional(),
        formaPagamento: z.string().max(100).optional(),
        obraId: z.string().uuid().optional(),
      })
      .strict(),
    divisao: z.array(z.object({ obraId: z.string().uuid(), valor: z.number().positive() }).strict()).min(1).max(20).optional(),
  })
  .strict();

const alterarConta = ferramenta({
  nome: "alterar_conta",
  descricao: "PROPÕE alterar uma conta EM ABERTO (vencimento, valor, descrição, favorecido/cliente, categoria, forma, projeto ou divisão entre projetos), pela ref. Não grava: o usuário confirma com SIM.",
  entrada: z
    .object({
      ref,
      vencimento: data.optional(),
      valor: z.number().positive().max(100_000_000).optional(),
      descricao: z.string().trim().min(1).max(300).optional(),
      favorecido: z.string().trim().min(1).max(200).optional(),
      categoria: z.enum(CATEGORIAS).optional(),
      forma_pagamento: z.enum(FORMAS).optional(),
      projeto: z.string().trim().min(1).max(120).optional().describe("Leva a conta inteira para este projeto"),
      divisao: divisaoPedida,
    })
    .strict(),
  modulos: ESCREVER_CONTAS,
  async executar(ctx, a) {
    const conta = await contaAbertaPelaRef(ctx, a.ref);
    const campos: z.infer<typeof dadosAlteracao>["campos"] = {};
    const mudancas: string[] = [];
    if (a.vencimento && a.vencimento !== conta.dataVencimento) {
      campos.dataVencimento = a.vencimento;
      mudancas.push(`• Vencimento: ${dataBr(conta.dataVencimento)} → ${dataBr(a.vencimento)}`);
    }
    if (a.valor !== undefined && Math.round(a.valor * 100) !== Math.round(conta.valor * 100)) {
      campos.valor = Math.round(a.valor * 100) / 100;
      mudancas.push(`• Valor: ${real(conta.valor)} → ${real(campos.valor)}`);
    }
    if (a.descricao && a.descricao !== conta.descricao) {
      campos.descricao = a.descricao;
      mudancas.push(`• Descrição: ${conta.descricao} → ${a.descricao}`);
    }
    if (a.favorecido && a.favorecido !== conta.favorecidoOuCliente) {
      campos.favorecidoOuCliente = a.favorecido;
      mudancas.push(`• ${conta.tipo === "pagar" ? "Favorecido" : "Cliente"}: ${conta.favorecidoOuCliente} → ${a.favorecido}`);
    }
    if (a.categoria && a.categoria !== conta.categoria) {
      const daqui = (await planoDaEmpresa(ctx.contas.empresaId, conta.tipo)).find((c) => c.chave === a.categoria);
      if (!daqui?.ativo) throw new PedidoIncompleto("Essa categoria não vale para esta conta. Pergunte qual usar.");
      campos.categoria = a.categoria;
      mudancas.push(`• Categoria: ${daqui.nome}`);
    }
    if (a.forma_pagamento && a.forma_pagamento !== conta.formaPagamento) {
      campos.formaPagamento = a.forma_pagamento;
      mudancas.push(`• Forma: ${(rotulosFormaPagamento as Record<string, string>)[a.forma_pagamento]}`);
    }

    // Projeto e divisão: uma conta já dividida precisa redividir junto quando o valor muda.
    const total = campos.valor ?? conta.valor;
    let divisao: { obraId: string; valor: number }[] | undefined;
    if (a.divisao) {
      if (conta.tipo !== "pagar") throw new PedidoIncompleto("Só despesas podem ser divididas entre projetos.");
      const partes = await resolverDivisao(ctx, a.divisao, total);
      divisao = partes.map(({ obraId, valor: parte }) => ({ obraId, valor: parte }));
      mudancas.push("• Divisão entre projetos:", ...partes.map((d) => `   ${d.nome}: ${real(d.valor)}`));
    } else if (a.projeto) {
      const projeto = (await resolverProjeto(ctx, a.projeto, conta.tipo))!;
      if (conta.rateios?.length) divisao = [{ obraId: projeto.id, valor: total }];
      else if (projeto.id !== conta.obraId) campos.obraId = projeto.id;
      if (divisao || campos.obraId) mudancas.push(`• Projeto: ${projeto.nome}`);
    } else if (campos.valor !== undefined && conta.rateios?.length) {
      divisao = escalarRateios(conta.rateios, total);
      mudancas.push("• A divisão entre projetos é refeita na mesma proporção.");
    }
    if (mudancas.length === 0) throw new PedidoIncompleto("Nada a mudar: os dados pedidos já são os da conta. Pergunte o que o usuário quer alterar.");
    const resumo = [`Vou alterar a conta ${conta.favorecidoOuCliente} (${conta.descricao}):`, ...mudancas, "", CONFIRMA].join("\n");
    return { proposta: { resumo, dados: { contaId: conta.id, campos, divisao } }, citadas: [citar(conta)] };
  },
  async efetivar(ctx, bruto) {
    const d = dadosAlteracao.parse(bruto);
    // Com divisão, ela vai primeiro (e leva o valor): o núcleo não deixa mudar o valor de uma conta dividida por fora, e
    // uma forma com baixa automática fecharia a conta antes de dividir.
    const { valor, ...semValor } = d.campos;
    let conta = d.divisao ? await contas.definirRateio(ctx.contas, d.contaId, d.divisao, valor) : null;
    const resto = d.divisao ? semValor : d.campos;
    if (Object.keys(resto).length) conta = await contas.atualizarConta(ctx.contas, d.contaId, resto);
    return { texto: `Pronto! Conta alterada: ${linhaConta(conta!)}.`, registroId: conta!.id };
  },
});

// ---------------------------------------------------------------------------------------------------------------------

const dadosCancelamento = z.object({ contaId: z.string().uuid(), motivo: z.string().max(500).optional() }).strict();

const cancelarConta = ferramenta({
  nome: "cancelar_conta",
  descricao: "PROPÕE cancelar uma conta EM ABERTO lançada por engano ou que não vale mais, pela ref. Não apaga: a conta fica como cancelada, com o motivo. O usuário confirma com SIM.",
  entrada: z.object({ ref, motivo: z.string().trim().min(1).max(300).optional() }).strict(),
  modulos: ESCREVER_CONTAS,
  async executar(ctx, a) {
    const conta = await contaAbertaPelaRef(ctx, a.ref);
    const resumo = [`Vou cancelar esta conta:`, `• ${linhaConta(conta)}`, ...(a.motivo ? [`• Motivo: ${a.motivo}`] : []), "", CONFIRMA].join("\n");
    return { proposta: { resumo, dados: { contaId: conta.id, motivo: a.motivo } }, citadas: [citar(conta)] };
  },
  async efetivar(ctx, bruto) {
    const d = dadosCancelamento.parse(bruto);
    const r = await contas.cancelarConta(ctx.contas, { contaId: d.contaId, motivo: d.motivo ?? "Cancelada pelo assistente do WhatsApp" });
    return { texto: [`Pronto! Conta cancelada: ${r.conta.favorecidoOuCliente} · ${real(r.conta.valor)}.`, ...(r.avisoEstoque ? [r.avisoEstoque] : [])].join("\n"), registroId: r.conta.id };
  },
});

const dadosEstorno = z.object({ contaId: z.string().uuid(), motivo: z.string().min(3).max(500) }).strict();

const desfazerBaixa = ferramenta({
  nome: "desfazer_baixa",
  descricao: "PROPÕE desfazer a baixa de uma conta marcada como paga/recebida por engano (volta a ficar em aberto), pela ref. Precisa do motivo. O usuário confirma com SIM.",
  entrada: z.object({ ref, motivo: z.string().trim().min(3).max(300) }).strict(),
  modulos: ESCREVER_CONTAS,
  async executar(ctx, a) {
    const conta = await contaPelaRef(ctx.contas, a.ref);
    if (!conta) throw new PedidoIncompleto("Conta não encontrada com essa ref. Procure de novo com listar_contas.");
    exigirEscrita(ctx, conta.tipo);
    if (conta.status !== "baixada") throw new PedidoIncompleto("Essa conta não está baixada; não há o que desfazer.");
    const resumo = [`Vou desfazer a baixa desta conta:`, `• ${linhaConta(conta)}`, `• Motivo: ${a.motivo}`, "", CONFIRMA].join("\n");
    return { proposta: { resumo, dados: { contaId: conta.id, motivo: a.motivo } }, citadas: [citar(conta)] };
  },
  async efetivar(ctx, bruto) {
    const conta = await contas.estornarBaixa(ctx.contas, dadosEstorno.parse(bruto));
    return { texto: `Pronto! A conta de ${conta.favorecidoOuCliente} (${real(conta.valor)}) voltou a ficar em aberto.`, registroId: conta.id };
  },
});

export const FERRAMENTAS_DE_ESCRITA: readonly Ferramenta[] = [lancarConta, darBaixa, alterarConta, cancelarConta, desfazerBaixa] as readonly Ferramenta[];
