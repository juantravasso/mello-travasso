import { MARCA } from "@/lib/marca";
import { normalizarTelefone } from "@/lib/rede/texto";

export interface DadosDoAcesso {
  nome: string;
  empresa: string;
  usuario: string;
  senhaTemporaria: string;
  validadeDias: number;
}

/** Texto para o dono encaminhar à pessoa: como entrar pela primeira vez e o que acontece depois. */
export function mensagemDeAcesso(d: DadosDoAcesso, site: string): string {
  const primeiroNome = d.nome.trim().split(/\s+/)[0] ?? "";
  return [
    `Olá, ${primeiroNome}! Seu acesso ao ${MARCA.nome} (${d.empresa}) está pronto.`,
    "",
    `1. Abra: ${site.replace(/\/+$/, "")}/login`,
    `2. Empresa: ${d.empresa}`,
    `3. Usuário: ${d.usuario}`,
    `4. Senha: ${d.senhaTemporaria}`,
    "",
    "Ao entrar, o sistema pede para você trocar a senha: escolha uma só sua, com pelo menos 8 caracteres. Só depois de trocar você consegue usar o sistema.",
    "",
    `Essa senha inicial vale por ${d.validadeDias} dias. Se vencer, peça ao responsável pela empresa para gerar outra.`,
  ].join("\n");
}

/** Link do WhatsApp com a mensagem pronta: direto na conversa quando há telefone válido, senão abre a lista de contatos. */
export function linkWhatsappComMensagem(mensagem: string, telefone?: string): string {
  const digitos = telefone ? normalizarTelefone(telefone) : null;
  return `https://wa.me/${digitos ? `55${digitos}` : ""}?text=${encodeURIComponent(mensagem)}`;
}
