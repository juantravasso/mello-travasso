"use client";

import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Select } from "@/components/ui/Select";
import { lerNumero } from "@/lib/formatadores";
import type { Obra } from "@/types";

export interface DestinoEditavel {
  obraId: string;
  quantidade: string;
}

/** Separa parte da quantidade de um item para projetos; o que sobra segue para o destino do item (o estoque). */
export function DestinosDoItem({
  destinos,
  projetos,
  quantidade,
  unidade,
  rotuloDaSobra,
  onChange,
}: {
  destinos: DestinoEditavel[];
  projetos: Obra[];
  quantidade: number;
  unidade: string;
  rotuloDaSobra: string;
  onChange: (destinos: DestinoEditavel[]) => void;
}) {
  const separado = destinos.reduce((s, d) => s + (lerNumero(d.quantidade) || 0), 0);
  const sobra = Math.round((quantidade - separado) * 1_000_000) / 1_000_000;
  const mudar = (indice: number, campo: keyof DestinoEditavel, valor: string) => onChange(destinos.map((d, i) => (i === indice ? { ...d, [campo]: valor } : d)));

  return (
    <div className="flex flex-col gap-2">
      {destinos.map((d, indice) => (
        <div key={indice} className="flex items-end gap-2">
          <div className="min-w-0 flex-1">
            <Select label="Parte para o projeto" value={d.obraId} onChange={(e) => mudar(indice, "obraId", e.target.value)}>
              <option value="">Escolha o projeto</option>
              {projetos.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.nome}
                </option>
              ))}
            </Select>
          </div>
          <div className="w-28">
            <Input label="Quantidade" inputMode="decimal" value={d.quantidade} onChange={(e) => mudar(indice, "quantidade", e.target.value)} />
          </div>
          <button type="button" aria-label="Tirar esta separação" className="flex size-11 items-center justify-center rounded-lg text-muted hover:text-danger" onClick={() => onChange(destinos.filter((_, i) => i !== indice))}>
            ×
          </button>
        </div>
      ))}
      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" variante="ghost" tamanho="sm" onClick={() => onChange([...destinos, { obraId: "", quantidade: "" }])} disabled={projetos.length === 0}>
          + Separar parte para um projeto
        </Button>
        {destinos.length > 0 && (
          <p className={`text-xs ${sobra < 0 ? "text-danger" : "text-muted"}`}>
            {sobra < 0
              ? `Separado ${Math.abs(sobra).toLocaleString("pt-BR")} ${unidade} além do que o item tem.`
              : `Sobram ${sobra.toLocaleString("pt-BR")} ${unidade} para ${rotuloDaSobra}.`}
          </p>
        )}
      </div>
    </div>
  );
}
