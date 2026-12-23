"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { mensagemDeErro } from "@/lib/mensagemErroAcao";
import { encerrarAtendimentoAdmin } from "@/services/data/server/atendimentoAdminActions";
import type { AtendimentoAberto } from "@/services/data/server/atendimentoCore.server";

const hora = (iso: string) => new Date(iso).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });

export function AtendimentosAdmin({ atendimentos }: { atendimentos: AtendimentoAberto[] }) {
  const router = useRouter();
  const [erro, setErro] = useState<string | null>(null);
  const [encerrando, setEncerrando] = useState<string | null>(null);
  const [ocupado, iniciar] = useTransition();

  function encerrar(usuarioId: string) {
    setErro(null);
    setEncerrando(usuarioId);
    iniciar(async () => {
      try {
        const r = await encerrarAtendimentoAdmin(usuarioId);
        if (!r.ok) setErro(r.mensagem);
        router.refresh();
      } catch (e) {
        setErro(mensagemDeErro(e));
      }
    });
  }

  return (
    <div className="flex max-w-3xl flex-col gap-4">
      <p className="text-sm text-muted">
        Responda pelo aparelho do WhatsApp do Elo. Cada resposta sua mantém o assistente quieto por mais 2 horas. Para encerrar, use o botão aqui ou escreva <strong className="font-semibold text-foreground">#encerrar</strong> na
        própria conversa (o cliente vê essa mensagem).
      </p>
      {erro && (
        <p role="alert" className="rounded-lg border border-danger bg-danger-bg px-3 py-2 text-sm text-danger">
          {erro}
        </p>
      )}
      {atendimentos.length === 0 ? (
        <Card className="text-sm text-muted">Ninguém esperando atendimento. O assistente está respondendo a todos.</Card>
      ) : (
        <ul className="flex flex-col gap-3">
          {atendimentos.map((a) => (
            <li key={a.usuarioId}>
              <Card className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex min-w-0 flex-col gap-1">
                  <p className="font-semibold text-foreground">
                    {a.nome} <span className="font-normal text-muted">· {a.empresa}</span>
                  </p>
                  <p className="text-sm tabular-nums text-muted">
                    {a.numero && <>+{a.numero} · </>}desde {hora(a.desde)} · o assistente volta sozinho às {hora(a.ate)}
                  </p>
                  {a.ultimoAssunto && <p className="break-words text-sm text-foreground/90">Último assunto com o assistente: “{a.ultimoAssunto}”</p>}
                </div>
                <Button type="button" variante="outline" className="shrink-0" disabled={ocupado} onClick={() => encerrar(a.usuarioId)}>
                  {ocupado && encerrando === a.usuarioId ? "Encerrando…" : "Encerrar atendimento"}
                </Button>
              </Card>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
