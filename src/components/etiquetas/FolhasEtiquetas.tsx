import { codigoDaEtiqueta, ETIQUETA, FOLHA, POSICOES } from "@/lib/erp/etiqueta";
import { formatarMoeda } from "@/lib/formatadores";
import type { ProdutoDoCatalogo } from "@/types";

export interface ConteudoEtiqueta {
  preco: boolean;
  barras: boolean;
  codigo: boolean;
  marca: boolean;
  data: boolean;
}

function Barras({ codigo }: { codigo: NonNullable<ReturnType<typeof codigoDaEtiqueta>> }) {
  const unidades = codigo.modulos.length + 20;
  return (
    <div style={{ display: "flex", flexDirection: "column", alignItems: "center", fontSize: "2.2mm" }}>
      <svg viewBox={`0 0 ${unidades} 10`} preserveAspectRatio="none" style={{ height: "9mm", width: `${Math.min(68, unidades * 0.33)}mm` }} aria-label={`Código de barras ${codigo.texto}`}>
        {codigo.modulos.map((barra, i) => (barra ? <rect key={i} x={i + 10} y={0} width={1.02} height={10} fill="#000" /> : null))}
      </svg>
      <span className="tabular-nums">{codigo.texto}</span>
    </div>
  );
}

/** Etiqueta 75 × 45 mm: sempre branca com texto preto, qualquer que seja o tema do app. */
function Etiqueta({ produto, conteudo, hoje }: { produto: ProdutoDoCatalogo; conteudo: ConteudoEtiqueta; hoje: string }) {
  const codigo = conteudo.barras ? codigoDaEtiqueta(produto.codigoBarras, produto.sku) : null;
  const preco = conteudo.preco ? produto.precoVenda : undefined;
  const rodape = [conteudo.codigo && produto.sku && `Cód. ${produto.sku}`, conteudo.data && hoje].filter(Boolean).join(" · ");
  return (
    <div style={{ width: `${ETIQUETA.largura}mm`, height: `${ETIQUETA.altura}mm`, padding: "2mm 3mm", display: "flex", flexDirection: "column", gap: "0.8mm", overflow: "hidden", background: "#fff", color: "#000", outline: "0.2mm dashed #bbb", outlineOffset: "-0.1mm", lineHeight: 1.1, textAlign: "center" }}>
      <p className="line-clamp-2" style={{ fontSize: "3.6mm", fontWeight: 700, textTransform: "uppercase", flexShrink: 0 }}>
        {produto.nome}
      </p>
      {conteudo.marca && produto.marca && <p style={{ fontSize: "2.4mm" }}>{produto.marca}</p>}
      <div style={{ flex: 1, minHeight: 0, display: "flex", alignItems: "center", justifyContent: "center" }}>
        {preco !== undefined && (
          <p className="tabular-nums" style={{ fontSize: codigo ? "8.5mm" : "12mm", fontWeight: 900, whiteSpace: "nowrap" }}>
            {formatarMoeda(preco)}
            {produto.unidade && <span style={{ fontSize: "2.8mm", fontWeight: 600 }}> / {produto.unidade}</span>}
          </p>
        )}
      </div>
      {codigo && <Barras codigo={codigo} />}
      {rodape && <p style={{ fontSize: "2.2mm" }}>{rodape}</p>}
    </div>
  );
}

export function FolhaA4({ posicoes, conteudo, hoje }: { posicoes: (ProdutoDoCatalogo | null)[]; conteudo: ConteudoEtiqueta; hoje: string }) {
  return (
    <div className="folha-a4" style={{ width: `${FOLHA.largura}mm`, height: `${FOLHA.altura}mm`, position: "relative", overflow: "hidden", background: "#fff" }}>
      {posicoes.map((produto, i) => {
        const p = POSICOES[i]!;
        return (
          produto && (
            <div key={i} style={{ position: "absolute", left: `${p.x}mm`, top: `${p.y}mm` }}>
              <div style={p.deitada ? { transformOrigin: "top left", transform: `translateX(${ETIQUETA.altura}mm) rotate(90deg)` } : undefined}>
                <Etiqueta produto={produto} conteudo={conteudo} hoje={hoje} />
              </div>
            </div>
          )
        );
      })}
    </div>
  );
}
