import "server-only";
import { prisma } from "@/lib/prisma";
import { verificarLimite } from "@/lib/auth/limite";
import { dataLocal } from "@/lib/calendario/tempo";
import { formatarNumeroCompra } from "@/lib/compras";
import { ACESSO, temAlgumModulo } from "@/lib/auth/modulos";
import { lerChaveNfe } from "@/lib/nfe/chaveAcesso";
import { ErroXml } from "@/lib/nfe/xml";
import { COMO_AJUSTAR } from "@/lib/whatsapp/compraConversa";
import { MIMES_DE_FOTO, montarRascunhoDaFoto, RESPOSTAS_FOTO, TAMANHO_MAX_FOTO_BYTES, textoDoRascunho, type ItemDoResumo } from "@/lib/whatsapp/compraPorFoto";
import { FORNECEDOR_NAO_LIDO } from "@/lib/whatsapp/compraPorFoto";
import type { MidiaBaixada } from "@/lib/whatsapp/cliente.server";
import type { MensagemRecebida } from "@/lib/whatsapp/vinculo";
import type { EntradaCompra, ResultadoExtracao, SolicitacaoExtracao } from "@/types";
import { salvarCompra, sugerirIdentificacao } from "./comprasCore.server";
import { garantirDeposito } from "./depositoCore.server";
import { registrarNaConversa } from "./assistente/assistenteCore.server";
import { rascunhoDaConversa, rascunhoDoXml, textoDoRascunhoAtual } from "./compraConversaCore.server";
import { xmlDaRecebida } from "./notasRecebidasCore.server";
import { ErroDeNegocio } from "./resultado.server";
import { registrarEvento } from "./eventosCore.server";
import { autorizarChat, type AutorWhatsapp } from "./whatsappAutor.server";
import { iniciarComprovante, iniciarDestinoCompra } from "./whatsappComprovanteCore.server";

// Foto ou XML da nota pelo WhatsApp → rascunho de compra no Depósito. Mesmas barreiras do site (plano com gestão, módulo de
// captura, perfil publicado, fora do somente leitura, limite de leituras por hora) e a MESMA gravação (salvarCompra).
// Nunca efetiva sozinho: a pessoa ajusta e conclui na conversa (assistente/compras). As dependências externas (baixar, ler com IA, responder) entram
// por parâmetro para o teste de integração rodar sem WhatsApp e sem IA.

const TAMANHO_MAX_XML_BYTES = 2 * 1024 * 1024;

/** Mesmo limite da leitura pelo site: as duas contam juntas por empresa. */
const LIMITE_POR_HORA = 30;

export interface DependenciasFoto {
  baixar: (mensagem: MensagemRecebida, limiteBytes: number) => Promise<MidiaBaixada>;
  extrair: (solicitacao: SolicitacaoExtracao) => Promise<ResultadoExtracao>;
  responder: (chatId: string, texto: string) => Promise<void>;
}

export type DesfechoFoto =
  | "nao_vinculado"
  | "sem_acesso"
  | "somente_leitura"
  | "repetida"
  | "limite"
  | "formato"
  | "nao_leu"
  | "rascunho"
  | "pergunta"
  | "falha";

// Número não vinculado NÃO recebe resposta do robô: pode ser alguém falando com o suporte (que é feito por pessoas).
const RESPOSTA_DO_DESFECHO: Partial<Record<DesfechoFoto, string>> = {
  sem_acesso: RESPOSTAS_FOTO.semAcesso,
  somente_leitura: RESPOSTAS_FOTO.somenteLeitura,
  limite: RESPOSTAS_FOTO.limite,
  formato: RESPOSTAS_FOTO.formato,
  nao_leu: RESPOSTAS_FOTO.naoLeu,
  falha: RESPOSTAS_FOTO.falha,
};

/**
 * Liga cada item a um produto do estoque pela memória do fornecedor, pelo nome igual ou pelo mais parecido. Sem nenhum,
 * o item fica sem produto: ele só é cadastrado quando a pessoa concluir a compra. O "parecido" pode errar (ex.: 50 kg ×
 * 25 kg): por isso o resumo pede para conferir.
 */
async function identificarItens(autor: AutorWhatsapp, entrada: EntradaCompra): Promise<ItemDoResumo[]> {
  const ctx = { empresaId: autor.empresaId, nome: autor.nome };
  const sugestoes = await sugerirIdentificacao(ctx, { fornecedorNome: entrada.fornecedorNome, itens: entrada.itens.map((i) => ({ descricao: i.descricao })) });
  return entrada.itens.map((item, i) => {
    const s = sugestoes[i];
    if (!s) return { descricao: item.descricao, produto: item.descricao, como: "novo" };
    item.produtoId = s.produtoId;
    return { descricao: item.descricao, produto: s.produtoNome, como: s.motivo === "parecido" ? "parecido" : "existente" };
  });
}

/** O rascunho que veio de um XML: mostra, ensina a ajustar e guarda na conversa. */
async function responderRascunho(autor: AutorWhatsapp, compraId: string, pedido: string, responder: (t: string) => Promise<unknown>): Promise<void> {
  const ctx = { empresaId: autor.empresaId, nome: autor.nome };
  const { numero } = await prisma.compra.findFirstOrThrow({ where: { id: compraId, empresaId: autor.empresaId }, select: { numero: true } });
  const texto = `${await textoDoRascunhoAtual(ctx, await rascunhoDaConversa(ctx, numero))}\n\n${COMO_AJUSTAR}`;
  await registrarEvento(prisma, { tipo: "whatsapp_compra_rascunho", empresaId: autor.empresaId, usuarioId: autor.usuarioId, chave: `whatsapp_compra:${compraId}` });
  await responder(texto);
  await registrarNaConversa(autor.usuarioId, autor.empresaId, pedido, texto);
}

/** Arquivo XML da nota mandado na conversa: não usa a IA nem conta no limite de leituras. */
async function receberXml(autor: AutorWhatsapp, mensagem: MensagemRecebida, deps: DependenciasFoto, responder: (t: string) => Promise<unknown>): Promise<DesfechoFoto> {
  let midia: MidiaBaixada;
  try {
    midia = await deps.baixar(mensagem, TAMANHO_MAX_XML_BYTES);
  } catch (erro) {
    if (!(erro instanceof Error && "status" in erro && erro.status === 413)) throw erro;
    await responder(RESPOSTAS_FOTO.formato);
    return "formato";
  }
  const xml = Buffer.from(midia.base64, "base64").toString("utf8");
  if (!/<(\w+:)?(nfeProc|NFe)[\s>]/.test(xml)) {
    await responder(RESPOSTAS_FOTO.formato);
    return "formato";
  }
  if (!temAlgumModulo(autor.pessoa, ACESSO.captura)) {
    await responder(RESPOSTAS_FOTO.semAcesso);
    return "sem_acesso";
  }
  try {
    const compraId = await rascunhoDoXml({ empresaId: autor.empresaId, nome: autor.nome }, xml, autor.fusoHorario);
    await responderRascunho(autor, compraId, "(enviei o XML de uma nota)", responder);
    return "rascunho";
  } catch (erro) {
    // Nota repetida ou XML que não é de NF-e: a mensagem já diz o que houve.
    if (!(erro instanceof ErroDeNegocio || erro instanceof ErroXml)) throw erro;
    await responder(erro.message);
    return "nao_leu";
  }
}

/** A chave saiu na foto e a busca na SEFAZ está ligada: usa o XML, que é exato. Qualquer falha volta para a foto. */
async function rascunhoPelaChaveDaFoto(autor: AutorWhatsapp, chaveLida: string | undefined, fotoDataUrl: string): Promise<string | null> {
  const chave = chaveLida ? lerChaveNfe(chaveLida)?.chave : undefined;
  if (!chave || !temAlgumModulo(autor.pessoa, ACESSO.captura)) return null;
  try {
    const xml = await xmlDaRecebida(autor.empresaId, chave);
    return await rascunhoDoXml({ empresaId: autor.empresaId, nome: autor.nome }, xml, autor.fusoHorario, fotoDataUrl);
  } catch (erro) {
    if (!(erro instanceof ErroDeNegocio || erro instanceof ErroXml)) console.error("[whatsapp/foto] busca pela chave falhou:", erro instanceof Error ? erro.name : "erro");
    return null;
  }
}

/** Trata uma mensagem com mídia. Devolve o desfecho (para teste e log); a resposta à pessoa já foi enviada. */
export async function processarFotoRecebida(mensagem: MensagemRecebida, deps: DependenciasFoto): Promise<DesfechoFoto> {
  const responder = (texto: string) => deps.responder(mensagem.chatId, texto).catch(() => console.error("[whatsapp/foto] resposta não enviada"));

  const autorizado = await autorizarChat(mensagem.chatId);
  // Sem permitirSomenteLeitura, empresa suspensa já chega como "somente_leitura".
  const autor = autorizado === "suspensa" ? "somente_leitura" : autorizado;
  if (typeof autor === "string") {
    const texto = RESPOSTA_DO_DESFECHO[autor];
    if (texto) await responder(texto);
    return autor;
  }

  // O mesmo webhook pode chegar duas vezes (o WAHA reenvia): a foto só é lida uma vez.
  if (mensagem.mensagemId) {
    const nova = await registrarEvento(prisma, {
      tipo: "whatsapp_foto_recebida",
      empresaId: autor.empresaId,
      usuarioId: autor.usuarioId,
      chave: `whatsapp_foto:${mensagem.mensagemId}`,
    });
    if (!nova) return "repetida";
  }

  if (mensagem.midia?.tipo !== "imagem") {
    try {
      return await receberXml(autor, mensagem, deps, responder);
    } catch (erro) {
      console.error("[whatsapp/xml] falha:", erro instanceof Error ? erro.name : "erro");
      await responder(RESPOSTAS_FOTO.falha);
      return "falha";
    }
  }

  const limite = await verificarLimite(`ia-extract:${autor.empresaId}`, LIMITE_POR_HORA, 60 * 60 * 1000);
  if (!limite.permitido) {
    await responder(RESPOSTAS_FOTO.limite);
    return "limite";
  }

  try {
    let midia: MidiaBaixada;
    try {
      midia = await deps.baixar(mensagem, TAMANHO_MAX_FOTO_BYTES);
    } catch (erro) {
      if (erro instanceof Error && "status" in erro && erro.status === 413) {
        await responder(RESPOSTAS_FOTO.formato);
        return "formato";
      }
      throw erro;
    }
    if (!MIMES_DE_FOTO.has(midia.mimetype) || midia.bytes > TAMANHO_MAX_FOTO_BYTES) {
      await responder(RESPOSTAS_FOTO.formato);
      return "formato";
    }

    await responder(RESPOSTAS_FOTO.lendo);
    const leitura = await deps.extrair({ imagemBase64: midia.base64, mimeType: midia.mimetype as SolicitacaoExtracao["mimeType"] });
    const fotoDataUrl = `data:${midia.mimetype};base64,${midia.base64}`;
    const lida = leitura.sucesso && leitura.dados && leitura.dados.confiancaExtracao > 0 ? leitura.dados : null;

    // Comprovante (Pix, transferência): não tem itens; pergunta do que se trata e para qual projeto, depois lança a conta.
    if (lida?.tipoDocumento === "comprovante") {
      const pergunta = await iniciarComprovante(
        autor,
        {
          valor: lida.valor ?? 0,
          data: lida.data && /^\d{4}-\d{2}-\d{2}$/.test(lida.data) ? lida.data : dataLocal(new Date(), autor.fusoHorario),
          favorecido: lida.favorecido?.trim() || FORNECEDOR_NAO_LIDO,
          descricao: lida.descricao,
        },
        fotoDataUrl,
      );
      if (!pergunta) {
        await responder(RESPOSTAS_FOTO.naoLeu);
        return "nao_leu";
      }
      await responder(pergunta);
      return "pergunta";
    }

    const pelaChave = await rascunhoPelaChaveDaFoto(autor, lida?.chaveAcesso, fotoDataUrl);
    if (pelaChave) {
      await responderRascunho(autor, pelaChave, "(enviei a foto de uma nota)", responder);
      return "rascunho";
    }

    const destinoId = await garantirDeposito(autor.empresaId);
    const entrada =
      lida ? montarRascunhoDaFoto(lida, { destinoId, hoje: dataLocal(new Date(), autor.fusoHorario), fotoDataUrl }) : null;
    if (!entrada) {
      await responder(RESPOSTAS_FOTO.naoLeu);
      return "nao_leu";
    }

    const ctx = { empresaId: autor.empresaId, nome: autor.nome };
    const resumoItens = await identificarItens(autor, entrada);

    const compra = await salvarCompra(ctx, entrada);
    const total = Math.round(entrada.itens.reduce((soma, i) => soma + i.valorTotal, 0) * 100) / 100;
    await registrarEvento(prisma, { tipo: "whatsapp_compra_rascunho", empresaId: autor.empresaId, usuarioId: autor.usuarioId, chave: `whatsapp_compra:${compra.id}` });
    const resumo = {
      numero: formatarNumeroCompra(compra.numero),
      fornecedor: entrada.fornecedorNome,
      total,
      itens: resumoItens,
    };
    // Com projetos cadastrados, pergunta para onde vão os produtos (Depósito ou um projeto); sem projeto, Depósito direto.
    const pergunta = await iniciarDestinoCompra(autor, { ...resumo, compraId: compra.id, depositoId: destinoId });
    const texto = pergunta ?? textoDoRascunho({ ...resumo, destino: "Depósito" });
    await responder(texto);
    await registrarNaConversa(autor.usuarioId, autor.empresaId, "(enviei a foto de uma nota)", pergunta ? `Li a nota: compra ${resumo.numero} em rascunho, de ${resumo.fornecedor}. ${texto}` : texto);
    return "rascunho";
  } catch (erro) {
    console.error("[whatsapp/foto] falha:", erro instanceof Error ? erro.name : "erro");
    await responder(RESPOSTAS_FOTO.falha);
    return "falha";
  }
}
