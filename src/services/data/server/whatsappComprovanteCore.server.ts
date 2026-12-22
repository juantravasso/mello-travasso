import "server-only";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { dataLocal } from "@/lib/calendario/tempo";
import { RESPOSTAS_FOTO, textoDoRascunho, textoPerguntaDestino, type ItemDoResumo } from "@/lib/whatsapp/compraPorFoto";
import { ACESSO, temAlgumModulo } from "@/lib/auth/modulos";
import {
  candidatasDeBaixa,
  descricaoDaConta,
  ehCancelar,
  lerEscolha,
  MAX_PROJETOS_NA_LISTA,
  OPCOES_CATEGORIA,
  TEXTOS_COMPROVANTE,
  textoBaixaFeita,
  textoContaLancada,
  textoEscolhaInvalida,
  textoPerguntaBaixa,
  textoPerguntaCategoria,
  textoPerguntaProjeto,
  VALIDADE_PENDENCIA_HORAS,
  type ContaCandidata,
  type DadosComprovante,
} from "@/lib/whatsapp/comprovante";
import { ehNao, ehSim } from "@/lib/whatsapp/assistente";
import type { MensagemRecebida } from "@/lib/whatsapp/vinculo";
import { registrarNaConversa } from "./assistente/assistenteCore.server";
import { registrarCaptura } from "./capturaCore.server";
import { baixarConta, criarConta } from "./contasCore.server";
import { registrarEvento } from "./eventosCore.server";
import { autorizarChat, type AutorWhatsapp } from "./whatsappAutor.server";
import { deCentavos, paraCentavos } from "@/lib/centavos";

// Comprovante (Pix, transferência) pelo WhatsApp: guarda o que a IA leu numa pendência, pergunta do que se trata e, com
// mais de um projeto, para qual projeto vai; então lança a conta a pagar pela MESMA gravação da captura do site
// (registrarCaptura), com a foto como comprovante. Uma pendência por usuário; vale 24 h.

type Responder = (texto: string) => Promise<unknown>;

export type DesfechoPendencia = "destino" | "baixado" | "sem_pendencia" | "ignorada" | "cancelado" | "pergunta" | "invalida" | "expirado" | "lancado" | "negado" | "sem_projeto" | "falha";

function lerDados(json: Prisma.JsonValue): DadosComprovante {
  return json as unknown as DadosComprovante;
}

/** Começa a conversa: grava a pendência (substitui uma anterior) e devolve a pergunta de categoria. null = sem valor legível. */
export async function iniciarComprovante(autor: AutorWhatsapp, dados: DadosComprovante, fotoDataUrl: string, agora: Date = new Date()): Promise<string | null> {
  if (!(dados.valor > 0)) return null;
  const iso = agora.toISOString();
  const expiraEm = new Date(agora.getTime() + VALIDADE_PENDENCIA_HORAS * 3_600_000).toISOString();
  // Antes de lançar um gasto novo, vê se o comprovante paga uma conta que já está em aberto (evita conta duplicada).
  const candidatas = await buscarCandidatasDeBaixa(autor, dados);
  const etapa = candidatas.length > 0 ? "baixa" : "categoria";
  const guardado = candidatas.length > 0 ? { ...dados, candidatas } : dados;
  const valor = { etapa, dados: guardado as unknown as Prisma.InputJsonValue, fotoDataUrl, expiraEm, atualizadoEm: iso };
  await prisma.pendenciaWhatsapp.upsert({
    where: { usuarioId: autor.usuarioId },
    create: { usuarioId: autor.usuarioId, empresaId: autor.empresaId, criadoEm: iso, ...valor },
    update: { empresaId: autor.empresaId, ...valor },
  });
  return candidatas.length > 0 ? textoPerguntaBaixa(dados, candidatas) : textoPerguntaCategoria(dados);
}

/** Contas a pagar em aberto, do mesmo valor do comprovante, que a pessoa pode baixar (quem não escreve em contas a pagar não vê a opção). */
async function buscarCandidatasDeBaixa(autor: AutorWhatsapp, dados: DadosComprovante): Promise<ContaCandidata[]> {
  if (!temAlgumModulo(autor.pessoa, ACESSO.contasPagarEscrever)) return [];
  const registros = await prisma.contaFinanceira.findMany({
    where: { empresaId: autor.empresaId, tipo: "pagar", status: "em_aberto", valorCentavos: paraCentavos(dados.valor) },
    select: { id: true, favorecidoOuCliente: true, descricao: true, valorCentavos: true, dataVencimento: true },
    orderBy: { dataVencimento: "asc" },
    take: 30,
  });
  return candidatasDeBaixa(
    registros.map((r) => ({ id: r.id, favorecido: r.favorecidoOuCliente, descricao: r.descricao, valor: deCentavos(r.valorCentavos), vencimento: r.dataVencimento })),
    dados,
  );
}

async function darBaixa(autor: AutorWhatsapp, pendenciaId: string, dados: DadosComprovante, fotoDataUrl: string, conta: ContaCandidata, responder: Responder): Promise<DesfechoPendencia> {
  // Consome a pendência ANTES de baixar: duas respostas iguais ao mesmo tempo baixam uma vez só.
  const consumida = await prisma.pendenciaWhatsapp.deleteMany({ where: { id: pendenciaId } });
  if (consumida.count === 0) return "sem_pendencia";
  // A conta precisa continuar em aberto e da empresa (alguém pode ter baixado ou cancelado no meio da conversa).
  const aindaAberta = await prisma.contaFinanceira.findFirst({ where: { id: conta.id, empresaId: autor.empresaId, tipo: "pagar", status: "em_aberto" }, select: { id: true } });
  if (!aindaAberta) {
    await responder(TEXTOS_COMPROVANTE.contaIndisponivel);
    return "expirado";
  }
  await baixarConta({ ...autor.pessoa, empresaId: autor.empresaId, nome: autor.nome }, { contaId: conta.id, dataBaixa: dados.data });
  // O comprovante vai junto, sem trocar um que a conta já tenha.
  await prisma.contaFinanceira.updateMany({ where: { id: conta.id, empresaId: autor.empresaId, comprovanteUrl: "" }, data: { comprovanteUrl: fotoDataUrl } });
  await registrarEvento(prisma, { tipo: "whatsapp_comprovante_baixa", empresaId: autor.empresaId, usuarioId: autor.usuarioId, chave: `whatsapp_comprovante_baixa:${conta.id}` });
  await responder(textoBaixaFeita({ ...dados, conta }));
  return "baixado";
}

async function projetosAtivos(empresaId: string) {
  return prisma.obra.findMany({
    where: { empresaId, ehDeposito: false, status: { in: ["em_andamento", "pausada"] } },
    orderBy: { atualizadoEm: "desc" },
    take: MAX_PROJETOS_NA_LISTA,
    select: { id: true, nome: true },
  });
}

async function lancar(autor: AutorWhatsapp, pendenciaId: string, dados: DadosComprovante, fotoDataUrl: string, projeto: { id: string; nome: string } | null, responder: Responder): Promise<DesfechoPendencia> {
  // Consome a pendência ANTES de lançar: duas respostas iguais ao mesmo tempo lançam uma conta só.
  const consumida = await prisma.pendenciaWhatsapp.deleteMany({ where: { id: pendenciaId } });
  if (consumida.count === 0) return "sem_pendencia";
  // Despesa geral não tem projeto: grava direto como conta a pagar (a captura exige um projeto). Com projeto, pela captura de sempre.
  const resultado = projeto
    ? await registrarCaptura(
        { empresaId: autor.empresaId, nome: autor.nome },
        {
          tipoDocumento: "comprovante",
          obraId: projeto.id,
          valor: dados.valor,
          data: dados.data,
          favorecido: dados.favorecido.slice(0, 200),
          descricao: descricaoDaConta(dados),
          categoria: dados.categoria,
          formaPagamento: "pix",
          observacao: "Lançada pelo comprovante enviado no WhatsApp.",
          comprovanteUrl: fotoDataUrl,
          itens: [],
        },
      )
    : {
        contaId: (
          await criarConta(
            { ...autor.pessoa, empresaId: autor.empresaId, nome: autor.nome },
            {
              tipo: "pagar",
              valor: dados.valor,
              dataLancamento: dados.data,
              dataVencimento: dados.data,
              favorecidoOuCliente: dados.favorecido.slice(0, 200),
              descricao: descricaoDaConta(dados),
              categoria: dados.categoria,
              formaPagamento: "pix",
              observacao: "Lançada pelo comprovante enviado no WhatsApp.",
              comprovanteUrl: fotoDataUrl,
              origemNotaFiscal: false,
              precisaCompletarCadastro: false,
            },
          )
        ).id,
      };
  const conta = await prisma.contaFinanceira.findUnique({ where: { id: resultado.contaId }, select: { status: true } });
  await registrarEvento(prisma, { tipo: "whatsapp_comprovante_lancado", empresaId: autor.empresaId, usuarioId: autor.usuarioId, chave: `whatsapp_comprovante:${resultado.contaId}` });
  const texto = textoContaLancada({ ...dados, projeto: projeto?.nome ?? null, baixada: conta?.status === "baixada" });
  await responder(texto);
  // O assistente precisa saber de qual conta se trata se a pessoa disser "paguei essa" ou "muda o projeto".
  await registrarNaConversa(autor.usuarioId, autor.empresaId, "(enviei um comprovante)", `${texto}\n[ref ${resultado.contaId.slice(0, 8)}]`);
  return "lancado";
}

const NEGADO: Record<string, string> = { sem_acesso: RESPOSTAS_FOTO.semAcesso, somente_leitura: RESPOSTAS_FOTO.somenteLeitura };

// ---------------------------------------------------------------------------------------------------------------------
// Destino dos produtos da nota fotografada: a compra nasce como rascunho no Depósito e, se a empresa tem projetos, a
// pessoa diz para onde vão (Depósito = estoque, para transferir depois; ou direto para um projeto). Mesma pendência
// (uma por usuário); sem resposta, ficam no Depósito.

interface DadosDestinoCompra {
  compraId: string;
  numero: string;
  fornecedor: string;
  total: number;
  itens: ItemDoResumo[];
  depositoId: string;
  projetos: { id: string; nome: string }[];
  podeCriar?: boolean;
}

/** Pergunta o destino dos produtos. Devolve o texto da pergunta, ou null quando não há projeto para escolher. */
export async function iniciarDestinoCompra(autor: AutorWhatsapp, d: Omit<DadosDestinoCompra, "projetos" | "podeCriar">, agora: Date = new Date()): Promise<string | null> {
  const projetos = await projetosAtivos(autor.empresaId);
  if (projetos.length === 0) return null;
  const iso = agora.toISOString();
  const expiraEm = new Date(agora.getTime() + VALIDADE_PENDENCIA_HORAS * 3_600_000).toISOString();
  const podeCriar = temAlgumModulo(autor.pessoa, ACESSO.obrasEscrever);
  const valor = { etapa: "destino_compra", dados: { ...d, projetos, podeCriar } as unknown as Prisma.InputJsonValue, fotoDataUrl: "", expiraEm, atualizadoEm: iso };
  await prisma.pendenciaWhatsapp.upsert({
    where: { usuarioId: autor.usuarioId },
    create: { usuarioId: autor.usuarioId, empresaId: autor.empresaId, criadoEm: iso, ...valor },
    update: { empresaId: autor.empresaId, ...valor },
  });
  return textoPerguntaDestino({ fornecedor: d.fornecedor, total: d.total, quantidadeItens: d.itens.length }, projetos.map((p) => p.nome), podeCriar);
}

const PERGUNTA_NOME_PROJETO = "Qual o nome do projeto novo? Escreva só o nome, ou CANCELAR.";

/** O que fazer depois que a pessoa disser o nome do projeto novo. */
type AposCriarProjeto = { para: "comprovante"; dados: DadosComprovante; fotoDataUrl: string } | { para: "compra"; compra: DadosDestinoCompra };

async function perguntarNomeDoProjeto(autor: AutorWhatsapp, depois: AposCriarProjeto, agora: Date): Promise<void> {
  const iso = agora.toISOString();
  const expiraEm = new Date(agora.getTime() + VALIDADE_PENDENCIA_HORAS * 3_600_000).toISOString();
  const fotoDataUrl = depois.para === "comprovante" ? depois.fotoDataUrl : "";
  const guardado = depois.para === "comprovante" ? { para: depois.para, dados: depois.dados } : depois;
  const valor = { etapa: "novo_projeto", dados: guardado as unknown as Prisma.InputJsonValue, fotoDataUrl, expiraEm, atualizadoEm: iso };
  await prisma.pendenciaWhatsapp.upsert({
    where: { usuarioId: autor.usuarioId },
    create: { usuarioId: autor.usuarioId, empresaId: autor.empresaId, criadoEm: iso, ...valor },
    update: valor,
  });
}

/** Aqui o texto livre é a resposta (o nome do projeto). CANCELAR desiste; SIM/NÃO ficam para o assistente. */
async function responderNomeDoProjeto(
  pendencia: { id: string; dados: Prisma.JsonValue; fotoDataUrl: string; expiraEm: string },
  mensagem: MensagemRecebida,
  responder: Responder,
  agora: Date,
): Promise<DesfechoPendencia> {
  const depois = pendencia.dados as unknown as AposCriarProjeto;
  const apagar = () => prisma.pendenciaWhatsapp.deleteMany({ where: { id: pendencia.id } });
  if (pendencia.expiraEm <= agora.toISOString()) {
    await apagar();
    return "expirado";
  }
  if (ehCancelar(mensagem.texto)) {
    await apagar();
    await responder(depois.para === "compra" ? "Certo, os produtos ficam no Depósito." : TEXTOS_COMPROVANTE.cancelado);
    return "cancelado";
  }
  const nome = mensagem.texto.trim().replace(/\s+/g, " ");
  if (ehSim(nome) || ehNao(nome)) return "ignorada";
  if (nome.length < 2 || nome.length > 120) {
    await responder(PERGUNTA_NOME_PROJETO);
    return "invalida";
  }
  const autor = await autorizarChat(mensagem.chatId);
  if (typeof autor === "string" || !temAlgumModulo(autor.pessoa, ACESSO.obrasEscrever)) {
    await apagar();
    if (typeof autor === "string" && NEGADO[autor]) await responder(NEGADO[autor]);
    return "negado";
  }
  // Já existe um projeto ativo com esse nome: usa ele, não cria outro igual.
  const existente = await prisma.obra.findFirst({
    where: { empresaId: autor.empresaId, ehDeposito: false, status: { not: "concluida" }, nome: { equals: nome, mode: "insensitive" } },
    select: { id: true, nome: true },
  });
  const iso = agora.toISOString();
  const projeto =
    existente ??
    (await prisma.obra.create({
      data: { empresaId: autor.empresaId, nome, cliente: "A definir", status: "em_andamento", dataInicio: dataLocal(agora, autor.fusoHorario), criadoEm: iso, atualizadoEm: iso },
      select: { id: true, nome: true },
    }));
  await responder(existente ? `Já existia o projeto ${projeto.nome}; vou usar ele.` : `Projeto ${projeto.nome} cadastrado.`);

  if (depois.para === "comprovante") return lancar(autor, pendencia.id, depois.dados, pendencia.fotoDataUrl, projeto, responder);
  await apagar();
  await moverCompraParaProjeto(autor, depois.compra, projeto, responder, agora);
  return "destino";
}

/** Leva a compra (ainda em rascunho) e os itens que estavam no Depósito para o projeto, e responde com o resumo. */
async function moverCompraParaProjeto(autor: AutorWhatsapp, d: DadosDestinoCompra, projeto: { id: string; nome: string }, responder: Responder, agora: Date): Promise<void> {
  const mudou = await prisma.$transaction(async (tx) => {
    const r = await tx.compra.updateMany({ where: { id: d.compraId, empresaId: autor.empresaId, status: "rascunho" }, data: { obraId: projeto.id, atualizadoEm: agora.toISOString() } });
    if (r.count === 0) return false;
    // Só os itens que estavam no destino padrão (o Depósito) mudam; um item já mandado para outro lugar no app fica.
    await tx.compraItem.updateMany({ where: { compraId: d.compraId, obraId: d.depositoId }, data: { obraId: projeto.id } });
    return true;
  });
  const resumo = textoDoRascunho({ numero: d.numero, fornecedor: d.fornecedor, total: d.total, destino: projeto.nome, itens: d.itens });
  await responder(mudou ? resumo : "Esta compra já foi efetivada ou cancelada; o destino não mudou.");
}

async function responderDestino(
  pendencia: { id: string; dados: Prisma.JsonValue; expiraEm: string },
  mensagem: MensagemRecebida,
  responder: Responder,
  agora: Date,
): Promise<DesfechoPendencia> {
  const d = pendencia.dados as unknown as DadosDestinoCompra;
  const resumo = (destino: string) => textoDoRascunho({ numero: d.numero, fornecedor: d.fornecedor, total: d.total, destino, itens: d.itens });
  // 1 = Depósito, depois os projetos e, quando a pessoa pode, "cadastrar um projeto novo".
  const max = d.projetos.length + 1 + (d.podeCriar ? 1 : 0);
  const escolha = lerEscolha(mensagem.texto, max);
  const cancelar = ehCancelar(mensagem.texto);
  const pareceResposta = cancelar || /^\s*(?:op[cç][aã]o\s*)?\d{1,2}\s*[.)\-]?\s*$/i.test(mensagem.texto);

  if (pendencia.expiraEm <= agora.toISOString() || cancelar) {
    await prisma.pendenciaWhatsapp.deleteMany({ where: { id: pendencia.id } });
    if (pareceResposta) await responder(resumo("Depósito"));
    return "expirado";
  }
  if (escolha === null) {
    if ((!pareceResposta && mensagem.texto.trim().length > 3) || ehSim(mensagem.texto) || ehNao(mensagem.texto)) return "ignorada";
    await responder(textoEscolhaInvalida(max));
    return "invalida";
  }
  const autor = await autorizarChat(mensagem.chatId);
  if (typeof autor === "string") {
    await prisma.pendenciaWhatsapp.deleteMany({ where: { id: pendencia.id } });
    if (NEGADO[autor]) await responder(NEGADO[autor]);
    return "negado";
  }
  const consumida = await prisma.pendenciaWhatsapp.deleteMany({ where: { id: pendencia.id } });
  if (consumida.count === 0) return "sem_pendencia";
  if (d.podeCriar && escolha === max) {
    await perguntarNomeDoProjeto(autor, { para: "compra", compra: d }, agora);
    await responder(PERGUNTA_NOME_PROJETO);
    return "pergunta";
  }
  if (escolha === 1) {
    await responder(resumo("Depósito"));
    return "destino";
  }
  const escolhido = d.projetos[escolha - 2];
  // O projeto precisa continuar sendo da empresa e a compra ainda em rascunho (alguém pode ter efetivado no app).
  const projeto = escolhido ? await prisma.obra.findFirst({ where: { id: escolhido.id, empresaId: autor.empresaId, ehDeposito: false }, select: { id: true, nome: true } }) : null;
  if (!projeto) {
    await responder(resumo("Depósito"));
    return "destino";
  }
  await moverCompraParaProjeto(autor, d, projeto, responder, agora);
  return "destino";
}

/**
 * Trata uma mensagem de texto de quem tem pergunta em aberto. Sem pendência, não faz nada (a conversa é do suporte). Com
 * pendência, reage a número e a CANCELAR; texto livre devolve "ignorada" (vai para o assistente).
 */
export async function responderPendencia(mensagem: MensagemRecebida, enviar: (chatId: string, texto: string) => Promise<void>, agora: Date = new Date()): Promise<DesfechoPendencia> {
  const responder: Responder = (texto) => enviar(mensagem.chatId, texto).catch(() => console.error("[whatsapp/comprovante] resposta não enviada"));
  const vinculo = await prisma.vinculoWhatsapp.findUnique({ where: { chatId: mensagem.chatId }, select: { usuarioId: true, verificadoEm: true } });
  if (!vinculo?.verificadoEm) return "sem_pendencia";
  const pendencia = await prisma.pendenciaWhatsapp.findUnique({ where: { usuarioId: vinculo.usuarioId } });
  if (!pendencia) return "sem_pendencia";
  if (pendencia.etapa === "destino_compra") return responderDestino(pendencia, mensagem, responder, agora);
  if (pendencia.etapa === "novo_projeto") return responderNomeDoProjeto(pendencia, mensagem, responder, agora);

  const dados = lerDados(pendencia.dados);
  // Na etapa "baixa" as opções são as contas candidatas mais "nenhuma: lançar como gasto novo".
  const max = pendencia.etapa === "projeto" ? (dados.projetos?.length ?? 0) + 1 + (dados.podeCriarProjeto ? 1 : 0) : pendencia.etapa === "baixa" ? (dados.candidatas?.length ?? 0) + 1 : OPCOES_CATEGORIA.length;
  const escolha = lerEscolha(mensagem.texto, max);
  const cancelar = ehCancelar(mensagem.texto);
  const pareceResposta = cancelar || /^\s*(?:op[cç][aã]o\s*)?\d{1,2}\s*[.)\-]?\s*$/i.test(mensagem.texto);

  if (pendencia.expiraEm <= agora.toISOString()) {
    await prisma.pendenciaWhatsapp.deleteMany({ where: { id: pendencia.id } });
    if (pareceResposta) await responder(TEXTOS_COMPROVANTE.expirado);
    return "expirado";
  }
  if (cancelar) {
    await prisma.pendenciaWhatsapp.deleteMany({ where: { id: pendencia.id } });
    await responder(TEXTOS_COMPROVANTE.cancelado);
    return "cancelado";
  }
  if (escolha === null) {
    // Texto livre no meio da pergunta: pode ser conversa com o suporte. Só avisa quando parece uma tentativa de resposta.
    // Conversa livre (não parece resposta), ou SIM/NÃO de uma operação do assistente: fica para o assistente, e a
    // pergunta do comprovante segue em aberto.
    if ((!pareceResposta && mensagem.texto.trim().length > 3) || ehSim(mensagem.texto) || ehNao(mensagem.texto)) return "ignorada";
    await responder(textoEscolhaInvalida(max));
    return "invalida";
  }

  const autor = await autorizarChat(mensagem.chatId);
  if (typeof autor === "string") {
    await prisma.pendenciaWhatsapp.deleteMany({ where: { id: pendencia.id } });
    if (NEGADO[autor]) await responder(NEGADO[autor]);
    return "negado";
  }

  try {
    if (pendencia.etapa === "baixa") {
      const candidatas = dados.candidatas ?? [];
      if (escolha <= candidatas.length) return await darBaixa(autor, pendencia.id, dados, pendencia.fotoDataUrl, candidatas[escolha - 1], responder);
      // "Nenhuma": segue o caminho de sempre, perguntando do que se trata.
      const semCandidatas: DadosComprovante = { ...dados, candidatas: undefined };
      await prisma.pendenciaWhatsapp.update({ where: { id: pendencia.id }, data: { etapa: "categoria", dados: semCandidatas as unknown as Prisma.InputJsonValue, atualizadoEm: agora.toISOString() } });
      await responder(textoPerguntaCategoria(semCandidatas));
      return "pergunta";
    }
    if (pendencia.etapa === "categoria") {
      const opcao = OPCOES_CATEGORIA[escolha - 1];
      const comCategoria: DadosComprovante = { ...dados, categoria: opcao.categoria, rotuloCategoria: opcao.rotulo };
      const projetos = await projetosAtivos(autor.empresaId);
      // Sem nenhum projeto cadastrado não há o que perguntar: é despesa geral. Com projetos, a última opção da lista é "Nenhum".
      if (projetos.length === 0) return await lancar(autor, pendencia.id, comCategoria, pendencia.fotoDataUrl, null, responder);
      const podeCriarProjeto = temAlgumModulo(autor.pessoa, ACESSO.obrasEscrever);
      await prisma.pendenciaWhatsapp.update({
        where: { id: pendencia.id },
        data: { etapa: "projeto", dados: { ...comCategoria, projetos, podeCriarProjeto } as unknown as Prisma.InputJsonValue, atualizadoEm: agora.toISOString() },
      });
      await responder(textoPerguntaProjeto(projetos, podeCriarProjeto));
      return "pergunta";
    }

    // Depois dos projetos vem "Nenhum (despesa geral)" e, quando a pessoa pode, "Cadastrar um projeto novo".
    if (dados.podeCriarProjeto && escolha === (dados.projetos?.length ?? 0) + 2) {
      await perguntarNomeDoProjeto(autor, { para: "comprovante", dados, fotoDataUrl: pendencia.fotoDataUrl }, agora);
      await responder(PERGUNTA_NOME_PROJETO);
      return "pergunta";
    }
    if (escolha === (dados.projetos?.length ?? 0) + 1) return await lancar(autor, pendencia.id, dados, pendencia.fotoDataUrl, null, responder);
    const escolhido = dados.projetos?.[escolha - 1];
    // O projeto escolhido precisa continuar sendo da empresa (pode ter sido apagado no meio da conversa).
    const projeto = escolhido ? await prisma.obra.findFirst({ where: { id: escolhido.id, empresaId: autor.empresaId, ehDeposito: false }, select: { id: true, nome: true } }) : null;
    if (!projeto) {
      await prisma.pendenciaWhatsapp.deleteMany({ where: { id: pendencia.id } });
      await responder(TEXTOS_COMPROVANTE.expirado);
      return "expirado";
    }
    return await lancar(autor, pendencia.id, dados, pendencia.fotoDataUrl, projeto, responder);
  } catch (erro) {
    console.error("[whatsapp/comprovante] falha:", erro instanceof Error ? erro.name : "erro");
    await responder(RESPOSTAS_FOTO.falha);
    return "falha";
  }
}
