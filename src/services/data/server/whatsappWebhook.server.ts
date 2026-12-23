import "server-only";
import { after } from "next/server";
import { obterModeloAssistente } from "@/services/ai/assistente.server";
import { obterProvedorExtracaoIA } from "@/services/ai/provedor.server";
import { obterTranscritor } from "@/services/ai/transcricao.server";
import { enviarEmail } from "@/lib/email/enviar.server";
import { baixarMidia, enviarArquivo, enviarTexto } from "@/lib/whatsapp/cliente.server";
import type { MensagemRecebida } from "@/lib/whatsapp/vinculo";
import { conversarComAssistente } from "./assistente/assistenteCore.server";
import { processarAudioRecebido } from "./assistente/audio.server";
import { processarFotoRecebida } from "./whatsappCompraCore.server";
import { responderPendencia } from "./whatsappComprovanteCore.server";
import { tratarMensagemRecebida } from "./whatsappCore.server";

// O que fazer com uma mensagem já autenticada e lida, seja qual for o provedor (WAHA ou uazapi), nesta ordem:
// áudio → transcrição e assistente; foto → leitura da nota; VINCULAR → vínculo; resposta a uma pergunta em aberto (comprovante); o resto → assistente.
// Número sem vínculo não recebe nada do robô (é conversa de suporte, feita por pessoas no próprio aparelho), e quem
// pede "falar com atendente" deixa o robô quieto por 2 h.

const RESPOSTAS = {
  vinculado: (nome: string) =>
    `Pronto${nome ? `, ${nome}` : ""}! Seu WhatsApp está vinculado ao Elo Negócios. Você vai receber por aqui os avisos da sua conta, e pode desligar quando quiser em Configurações.`,
  codigo_invalido: "Esse código não vale mais ou não existe. Gere um novo em Configurações, no Elo Negócios, e envie de novo.",
  chat_em_uso: "Este WhatsApp já está vinculado a outra conta do Elo Negócios. Para usar nesta, desvincule na outra em Configurações.",
} as const;

export async function responderMensagemRecebida(mensagem: MensagemRecebida, origem: string): Promise<void> {
  if (mensagem.midia?.tipo === "audio") {
    // Transcrever + IA levam segundos: responde o webhook já e processa depois (after), dentro do maxDuration da rota.
    after(async () => {
      try {
        await processarAudioRecebido(mensagem, { modelo: obterModeloAssistente(), enviar: enviarTexto, enviarArquivo, enviarEmail, transcritor: obterTranscritor(), baixar: baixarMidia });
      } catch (erro) {
        console.error(`[webhooks/${origem}] áudio não processado:`, erro instanceof Error ? erro.name : "erro");
      }
    });
    return;
  }
  if (mensagem.midia) {
    // Ler a nota com IA leva segundos: o webhook responde já, e a leitura roda depois da resposta (after), dentro do
    // maxDuration da rota. A pessoa recebe "Lendo a nota…" e depois o resumo do rascunho.
    after(async () => {
      try {
        await processarFotoRecebida(mensagem, {
          baixar: baixarMidia,
          extrair: (s) => obterProvedorExtracaoIA().extrair(s),
          responder: enviarTexto,
        });
      } catch (erro) {
        console.error(`[webhooks/${origem}] foto não processada:`, erro instanceof Error ? erro.name : "erro");
      }
    });
    return;
  }
  const resultado = await tratarMensagemRecebida(mensagem);
  if (resultado.tipo === "ignorada") {
    // Resposta a uma pergunta em aberto (comprovante: do que se trata, qual projeto). Sem pergunta, vai para o assistente.
    const desfecho = await responderPendencia(mensagem, enviarTexto);
    if (desfecho !== "sem_pendencia" && desfecho !== "ignorada") return;
    // A IA leva segundos: responde o webhook já e conversa depois (after), dentro do maxDuration da rota.
    after(async () => {
      try {
        await conversarComAssistente(mensagem, { modelo: obterModeloAssistente(), enviar: enviarTexto, enviarArquivo, enviarEmail });
      } catch (erro) {
        console.error(`[webhooks/${origem}] assistente falhou:`, erro instanceof Error ? erro.name : "erro");
      }
    });
    return;
  }
  const texto = resultado.tipo === "vinculado" ? RESPOSTAS.vinculado(resultado.primeiroNome) : RESPOSTAS[resultado.tipo];
  // A resposta é cortesia: se o provedor falhar, o vínculo já foi gravado e o webhook não precisa ser repetido.
  await enviarTexto(mensagem.chatId, texto).catch((e) => console.error(`[webhooks/${origem}] resposta não enviada:`, e instanceof Error ? e.name : "erro"));
}
