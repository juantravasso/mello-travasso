/** Título de coluna que ordena a tabela ao clicar (clicar de novo inverte). */
export function ThOrdenavel({ rotulo, ativa, direcao, aoOrdenar, alinhar = "esquerda" }: { rotulo: string; ativa: boolean; direcao: "asc" | "desc"; aoOrdenar: () => void; alinhar?: "esquerda" | "direita" }) {
  return (
    <th scope="col" aria-sort={ativa ? (direcao === "asc" ? "ascending" : "descending") : "none"} className={`whitespace-nowrap px-1.5 py-2 font-semibold ${alinhar === "direita" ? "text-right" : "text-left"}`}>
      <button type="button" onClick={aoOrdenar} title={`Ordenar por ${rotulo.toLowerCase()}`} className={`inline-flex items-center gap-1 rounded hover:text-foreground ${ativa ? "text-foreground" : ""}`}>
        {rotulo}
        <span aria-hidden className={ativa ? "" : "opacity-40"}>{!ativa ? "↕" : direcao === "asc" ? "↑" : "↓"}</span>
      </button>
    </th>
  );
}
