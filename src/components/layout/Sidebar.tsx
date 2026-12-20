"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Fragment, useEffect, useRef, useState, type ReactNode } from "react";
import { cn } from "@/lib/cn";
import { MAXIMO_FAVORITOS } from "@/lib/layout/favoritos";
import { useFavoritos } from "@/hooks/useFavoritos";
import { useBarraLateral } from "./BarraLateralContext";
import { IconeEstrela, IconeMenu } from "./icones";
import { Logo } from "./Logo";
import { itemAtivo, secaoDoItem, TITULO_GRUPO, type GrupoNavegacao, type ItemNavegacao } from "./navegacao";
import { ResumoPlano } from "./ResumoPlano";
import { useItensNavegacao } from "./useItensNavegacao";

// Grupos do corpo da barra; "conta" (planos, ajuda, configurações) fica no rodapé.
const GRUPOS_DO_CORPO: readonly GrupoNavegacao[] = ["profissionais", "gestao", "admin"];

// Com a barra recolhida o nome só aparece no tooltip; aberta, o próprio item mostra o nome.
function ComTooltip({ rotulo, ativo, children }: { rotulo: string; ativo: boolean; children: ReactNode }) {
  if (!ativo) return <>{children}</>;
  return (
    <div className="group relative flex justify-center">
      {children}
      <span className="pointer-events-none absolute left-full top-1/2 z-40 ml-2 -translate-y-1/2 whitespace-nowrap rounded-md border border-border bg-card px-2.5 py-1.5 text-xs font-medium text-foreground opacity-0 shadow-lg transition-opacity delay-150 group-hover:opacity-100">
        {rotulo}
      </span>
    </div>
  );
}

/** Barra lateral do computador. No celular o equivalente é o MenuMovel, aberto pelo hambúrguer do topo. */
export function Sidebar({ temGestao, admin }: { temGestao: boolean; admin: boolean }) {
  const pathname = usePathname();
  const { expandida, alternar } = useBarraLateral();
  const [aviso, setAviso] = useState<string | null>(null);
  // Sem o plano de gestão, os módulos continuam visíveis (apagados) e levam à página de apresentação: o gratuito vê o
  // que existe sem bloqueio agressivo. Funcionário só vê os módulos que o dono liberou (useItensNavegacao).
  const itens = useItensNavegacao(admin);
  const corpo = itens.filter((i) => GRUPOS_DO_CORPO.includes(i.grupo));
  const rodape = itens.filter((i) => i.grupo === "conta");
  const { favoritos, alternar: alternarFavorito } = useFavoritos(itens.map((i) => i.href));
  // "Minha conta" fica fechada para a lista de módulos ter a altura toda; abre sozinha quando se está numa página dela.
  const naConta = rodape.some((i) => itemAtivo(i, pathname));
  const [contaAberta, setContaAberta] = useState(false);
  const mostrarConta = contaAberta || naConta;
  // A aba atual nunca fica escondida abaixo da dobra.
  const lista = useRef<HTMLElement>(null);
  useEffect(() => {
    lista.current?.querySelector('[aria-current="page"]')?.scrollIntoView({ block: "nearest" });
  }, [pathname, expandida]);

  // Estrela ao lado de cada aba (barra aberta): fixa a aba na barra de baixo do celular, no máximo MAXIMO_FAVORITOS.
  function estrela(item: ItemNavegacao) {
    const favorito = favoritos.includes(item.href);
    return (
      <button
        type="button"
        aria-pressed={favorito}
        aria-label={favorito ? `Tirar ${item.rotulo} dos favoritos` : `Favoritar ${item.rotulo}`}
        title={favorito ? "Tirar dos favoritos" : "Favoritar (fixa na barra de baixo do celular)"}
        onClick={() => setAviso(alternarFavorito(item.href).limiteAtingido ? `Você pode favoritar até ${MAXIMO_FAVORITOS} abas. Tire uma estrela para escolher outra.` : null)}
        className={cn(
          "absolute right-0.5 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-md transition-opacity focus-visible:opacity-100 focus-visible:outline-2 focus-visible:outline-primary",
          favorito ? "text-warning" : "text-muted hover:text-foreground [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover/linha:opacity-100",
        )}
      >
        <IconeEstrela preenchida={favorito} className="h-4 w-4" />
      </button>
    );
  }

  const classeItem = (ativo: boolean, destaque = false) =>
    cn(
      "flex items-center rounded-lg transition-colors",
      expandida ? "h-9 w-full gap-3 px-3" : "h-11 w-11 justify-center",
      ativo ? "bg-primary/15 font-semibold text-primary" : destaque ? "text-primary hover:bg-primary/10" : "text-muted hover:bg-surface-2 hover:text-foreground",
    );
  // O espaço da estrela só é reservado quando ela aparece, para o nome não ser cortado à toa.
  const espacoDaEstrela = (item: ItemNavegacao) =>
    favoritos.includes(item.href) ? "pr-9" : "pr-9 [@media(hover:hover)]:pr-3 [@media(hover:hover)]:group-hover/linha:pr-9 [@media(hover:hover)]:group-focus-within/linha:pr-9";

  return (
    <aside
      className={cn(
        "fixed inset-y-0 left-0 z-30 hidden flex-col border-r border-border bg-sidebar transition-[width] duration-200 motion-reduce:transition-none md:flex",
        expandida ? "w-64" : "w-[68px] items-center",
      )}
    >
      <div className={cn("flex w-full items-center border-b border-border py-4", expandida ? "justify-between gap-2 px-3" : "flex-col gap-3")}>
        {expandida ? <Logo tamanho="sm" className="min-w-0" /> : <Logo tamanho="sm" comTexto={false} />}
        <button
          type="button"
          onClick={alternar}
          aria-label={expandida ? "Recolher barra lateral" : "Expandir barra lateral"}
          aria-expanded={expandida}
          className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-lg text-muted transition-colors hover:bg-surface-2 hover:text-foreground focus-visible:outline-2 focus-visible:outline-primary"
        >
          <IconeMenu className="h-5 w-5" />
        </button>
      </div>

      {/* Recolhida: sem overflow-y-auto: definir só o eixo Y como auto faz o navegador tratar o eixo X como auto também,
          cortando o tooltip que aparece à direita do ícone. Só em telas curtas (onde as abas não cabem) a lista passa a
          rolar, e nelas o tooltip pode ser cortado: é melhor que as abas se sobreporem ao rodapé. */}
      <nav ref={lista} className={cn("min-h-0 w-full flex-1 py-3", expandida ? "overflow-y-auto px-2 [scrollbar-width:thin]" : "px-2 [@media(max-height:900px)]:overflow-y-auto [@media(max-height:900px)]:overflow-x-hidden [@media(max-height:900px)]:[scrollbar-width:none]")}>
        {aviso && expandida && (
          <p role="status" className="mb-2 rounded-md border border-warning/40 bg-warning-bg px-3 py-2 text-xs text-warning">
            {aviso}
          </p>
        )}
        <ul className={cn("flex flex-col", expandida ? "gap-0.5" : "gap-1")}>
          {corpo.map((item, indice) => {
            const anterior = corpo[indice - 1];
            const novoGrupo = !anterior || secaoDoItem(anterior) !== secaoDoItem(item);
            const bloqueado = item.gestao && !temGestao;
            const ativo = itemAtivo(item, pathname);
            return (
              <Fragment key={item.href}>
                {novoGrupo &&
                  (expandida ? (
                    <li className="px-3 pb-1 pt-4 text-[10px] font-semibold uppercase tracking-widest text-muted first:pt-0">{secaoDoItem(item)}</li>
                  ) : (
                    indice > 0 && <li role="separator" className="mx-2 my-2 border-t border-border" />
                  ))}
                <li className={cn(expandida && "group/linha relative")}>
                  <ComTooltip rotulo={bloqueado ? `${item.rotulo} (plano de gestão)` : item.rotulo} ativo={!expandida}>
                    <Link
                      href={item.href}
                      aria-label={item.rotulo}
                      aria-current={ativo ? "page" : undefined}
                      className={cn(classeItem(ativo, item.destaque), bloqueado && "opacity-50", expandida && espacoDaEstrela(item))}
                    >
                      <item.Icone className="h-5 w-5 flex-shrink-0" />
                      {expandida && <span className="truncate text-sm font-medium">{item.rotulo}</span>}
                    </Link>
                  </ComTooltip>
                  {expandida && estrela(item)}
                </li>
              </Fragment>
            );
          })}
        </ul>
      </nav>

      <div className={cn("flex w-full flex-col gap-1 border-t border-border py-2", expandida ? "px-2" : "items-center px-2")}>
        {expandida && (
          <>
            <ResumoPlano compacto />
            <button type="button" aria-expanded={mostrarConta} onClick={() => setContaAberta((v) => !v)} className={cn(classeItem(false), "justify-between")}>
              <span className="text-sm font-medium">{TITULO_GRUPO.conta}</span>
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} aria-hidden className={cn("h-4 w-4 transition-transform motion-reduce:transition-none", !mostrarConta && "rotate-180")}>
                <path strokeLinecap="round" strokeLinejoin="round" d="m6 9 6 6 6-6" />
              </svg>
            </button>
          </>
        )}
        {(!expandida || mostrarConta) &&
          rodape.map((item) => (
            <div key={item.href} className={cn(expandida && "group/linha relative")}>
              <ComTooltip rotulo={item.rotulo} ativo={!expandida}>
                <Link href={item.href} aria-label={item.rotulo} aria-current={itemAtivo(item, pathname) ? "page" : undefined} className={cn(classeItem(itemAtivo(item, pathname)), expandida && espacoDaEstrela(item))}>
                  <item.Icone className="h-5 w-5 flex-shrink-0" />
                  {expandida && <span className="truncate text-sm font-medium">{item.rotulo}</span>}
                </Link>
              </ComTooltip>
              {expandida && estrela(item)}
            </div>
          ))}
      </div>
    </aside>
  );
}
