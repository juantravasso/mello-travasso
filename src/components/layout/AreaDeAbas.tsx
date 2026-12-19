"use client";

import { Activity } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Button } from "@/components/ui/Button";
import { Modal } from "@/components/ui/Modal";
import { cn } from "@/lib/cn";
import { abaVizinha, MAXIMO_ABAS } from "@/lib/layout/abas";
import { ContextoDaTela, moduloDoCaminho, useAbas, useAcoesAbas } from "./AbasContext";
import { ITENS_NAVEGACAO } from "./navegacao";

const itemDo = (modulo: string) => ITENS_NAVEGACAO.find((i) => i.href === modulo);

/** Abas dos módulos abertos: clicar volta onde parou; o × fecha e libera a tela. */
export function BarraAbas() {
  const caminho = usePathname();
  const router = useRouter();
  const { abas, ultimo } = useAbas();
  const acoes = useAcoesAbas();
  const atual = moduloDoCaminho(caminho)?.href;
  if (abas.length === 0) return null;

  function fechar(modulo: string) {
    if (modulo === atual) {
      const vizinha = abaVizinha(abas, modulo);
      router.push(vizinha ? (ultimo[vizinha] ?? vizinha) : "/dashboard");
    }
    // O painel sozinho não tem para onde ir: fechá-lo estando nele só o reabriria.
    if (modulo !== atual || modulo !== "/dashboard" || abas.length > 1) acoes?.fechar(modulo);
  }

  return (
    <nav aria-label="Módulos abertos" className="flex items-end gap-0.5 overflow-x-auto border-b border-border bg-surface-2 px-2 pt-1 md:px-6">
      {abas.map((modulo) => {
        const item = itemDo(modulo);
        if (!item) return null;
        const ativa = modulo === atual;
        return (
          <span key={modulo} className={cn("flex shrink-0 items-center rounded-t-lg border-t-2", ativa ? "border-primary bg-card font-semibold" : "border-transparent text-muted hover:bg-card")}>
            <Link href={ativa ? modulo : (ultimo[modulo] ?? modulo)} aria-current={ativa ? "page" : undefined} className="flex items-center gap-1.5 whitespace-nowrap py-2 pl-3 pr-1 text-sm">
              <item.Icone className="h-4 w-4" />
              {item.rotulo}
            </Link>
            <button type="button" onClick={() => fechar(modulo)} aria-label={`Fechar ${item.rotulo}`} title="Fechar" className="mr-1 flex size-6 items-center justify-center rounded text-muted hover:bg-danger-bg hover:text-danger">
              ×
            </button>
          </span>
        );
      })}
    </nav>
  );
}

/** As telas guardadas: a atual aparece, as outras ficam escondidas sem perder o que foi digitado. */
export function TelasAbertas() {
  const caminho = usePathname();
  const router = useRouter();
  const { telas, abas, ultimo, pendente } = useAbas();
  const acoes = useAcoesAbas();

  return (
    <>
      {telas.map((tela) => (
        <Activity key={tela.caminho} mode={tela.caminho === caminho ? "visible" : "hidden"}>
          <div>
            <ContextoDaTela tela={tela}>{tela.elemento}</ContextoDaTela>
          </div>
        </Activity>
      ))}
      {pendente?.caminho === caminho && (
        <Modal titulo="Muitas abas abertas" onFechar={() => router.back()}>
          <p className="mb-3 text-sm text-muted">
            Você já tem {MAXIMO_ABAS} módulos abertos. Feche um para abrir <strong className="text-foreground">{itemDo(pendente.modulo)?.rotulo}</strong>. O que não foi salvo no módulo fechado se perde.
          </p>
          <div className="flex flex-col gap-2">
            {abas.map((modulo) => (
              <Button key={modulo} variante="outline" onClick={() => acoes?.fechar(modulo)} title={ultimo[modulo]}>
                Fechar {itemDo(modulo)?.rotulo}
              </Button>
            ))}
            <Button variante="ghost" onClick={() => router.back()}>
              Voltar
            </Button>
          </div>
        </Modal>
      )}
    </>
  );
}
