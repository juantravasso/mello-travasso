"use client";

import { useEffect, useId, useRef, useState } from "react";
import { cn } from "@/lib/cn";

interface AutocompleteProps {
  label?: string;
  value: string;
  onChange: (valor: string) => void;
  /** Valores que aparecem na lista conforme a pessoa digita. O que ela digitar continua valendo, mesmo fora da lista. */
  sugestoes: readonly string[];
  placeholder?: string;
  id?: string;
  className?: string;
  disabled?: boolean;
  maxLength?: number;
}

const semAcento = (t: string) =>
  t
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase();

/**
 * Campo de texto livre com lista de sugestões própria (no lugar do <datalist> nativo, que muda de cara em cada
 * navegador e no celular). Digitar filtra a lista; clicar numa sugestão preenche; Esc ou clicar fora fecha.
 */
export function Autocomplete({ label, value, onChange, sugestoes, placeholder, id, className, disabled, maxLength }: AutocompleteProps) {
  const [aberto, setAberto] = useState(false);
  const [ativo, setAtivo] = useState(-1);
  const containerRef = useRef<HTMLDivElement>(null);
  const idGerado = useId();
  const idFinal = id ?? idGerado;

  const termo = semAcento(value.trim());
  const filtradas = sugestoes.filter((s) => s !== value && (termo === "" || semAcento(s).includes(termo))).slice(0, 8);

  useEffect(() => {
    if (!aberto) return;
    function aoClicarFora(e: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) setAberto(false);
    }
    document.addEventListener("mousedown", aoClicarFora);
    return () => document.removeEventListener("mousedown", aoClicarFora);
  }, [aberto]);

  function escolher(s: string) {
    onChange(s);
    setAberto(false);
    setAtivo(-1);
  }

  function aoTeclar(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === "Escape") return setAberto(false);
    if (!aberto || filtradas.length === 0) return;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setAtivo((a) => (a + 1) % filtradas.length);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setAtivo((a) => (a <= 0 ? filtradas.length - 1 : a - 1));
    } else if (e.key === "Enter" && ativo >= 0) {
      e.preventDefault();
      escolher(filtradas[ativo]);
    }
  }

  return (
    <label className="flex min-w-0 flex-col gap-1 text-sm" htmlFor={idFinal}>
      {label && <span className="font-medium text-foreground">{label}</span>}
      <div ref={containerRef} className="relative">
        <input
          id={idFinal}
          type="text"
          role="combobox"
          aria-expanded={aberto && filtradas.length > 0}
          aria-controls={`${idFinal}-lista`}
          aria-autocomplete="list"
          autoComplete="off"
          value={value}
          disabled={disabled}
          maxLength={maxLength}
          placeholder={placeholder}
          onChange={(e) => {
            onChange(e.target.value);
            setAberto(true);
            setAtivo(-1);
          }}
          onFocus={() => setAberto(true)}
          onKeyDown={aoTeclar}
          className={cn(
            "h-11 w-full min-w-0 max-w-full rounded-lg border border-border bg-surface px-3 text-base text-foreground outline-none transition-colors placeholder:text-muted focus:border-primary disabled:cursor-not-allowed disabled:opacity-50",
            className,
          )}
        />
        {aberto && filtradas.length > 0 && (
          <div id={`${idFinal}-lista`} role="listbox" className="absolute left-0 right-0 top-[calc(100%+4px)] z-30 max-h-56 overflow-y-auto rounded-lg border border-border bg-card p-1 shadow-lg">
            {filtradas.map((s, i) => (
              <button
                key={s}
                type="button"
                role="option"
                aria-selected={i === ativo}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => escolher(s)}
                className={cn("flex w-full items-center rounded-md px-3 py-2 text-left text-sm text-foreground transition-colors hover:bg-surface-2", i === ativo && "bg-surface-2")}
              >
                {s}
              </button>
            ))}
          </div>
        )}
      </div>
    </label>
  );
}
