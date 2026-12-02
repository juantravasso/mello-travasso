"use client";

import { useState } from "react";
import { linkWhatsappComMensagem, mensagemDeAcesso, type DadosDoAcesso } from "@/lib/mensagemAcesso";
import { Button } from "@/components/ui/Button";

/**
 * Depois de criar o acesso, o dono encaminha por WhatsApp (ou copia) a mensagem com o link, a empresa, o usuário e a
 * senha inicial. Tudo acontece no navegador dele: a senha vai direto para o WhatsApp dele, nenhum servidor nosso a recebe de novo.
 */
export function EnviarAcessoWhatsapp({ acesso, telefone }: { acesso: DadosDoAcesso; telefone?: string }) {
  const [copiado, setCopiado] = useState(false);

  function abrirWhatsapp() {
    const mensagem = mensagemDeAcesso(acesso, window.location.origin);
    window.open(linkWhatsappComMensagem(mensagem, telefone), "_blank", "noopener,noreferrer");
  }

  async function copiar() {
    try {
      await navigator.clipboard.writeText(mensagemDeAcesso(acesso, window.location.origin));
      setCopiado(true);
      setTimeout(() => setCopiado(false), 3000);
    } catch {
      setCopiado(false);
    }
  }

  return (
    <div className="flex flex-col gap-2 sm:flex-row">
      <Button type="button" onClick={abrirWhatsapp} className="flex-1">
        Enviar por WhatsApp
      </Button>
      <Button type="button" variante="outline" onClick={copiar} className="flex-1">
        {copiado ? "Mensagem copiada" : "Copiar mensagem"}
      </Button>
    </div>
  );
}
