import { normalizarBusca } from "@/lib/rede/texto";

// Busca de produto pelo que a pessoa fala: "cimento", "areia media", "cp2 votoran". Funciona como "contém", palavra por
// palavra e sem ligar para acento, ordem ou plural, no nome, na marca, na referência e no código.

export interface ProdutoBuscado {
  id: string;
  nome: string;
  marca?: string | null;
  referencia?: string | null;
  sku?: string | null;
  codigoBarras?: string | null;
  codigosBarrasExtras?: string[];
}

export interface ResultadoBusca<P> {
  /** "exato": é este. "contem": todos têm tudo o que foi dito. "parcial": têm só alguma palavra importante. */
  tipo: "exato" | "contem" | "parcial" | "nenhum";
  achados: P[];
}

const LIGACAO = new Set(["de", "da", "do", "das", "dos", "com", "para", "pra", "e", "a", "o", "os", "as", "em", "um", "uma"]);
const EMBALAGEM = new Set("saco caixa lata metro barra pacote galao rolo peca unidade balde milheiro quilo kilo litro un pc cx kg".split(" "));
const PLURAL: Record<string, string> = { galoes: "galao", metros: "metro" };

const singular = (p: string) => PLURAL[p] ?? (p.length > 3 && /[a-z]s$/.test(p) ? p.slice(0, -1) : p);
const separar = (t: string) => normalizarBusca(t).replace(/[^a-z0-9]+/g, " ").trim();

/** Palavras que identificam o produto; embalagem só conta se não houver mais nada ("sacos"). */
function palavrasDaBusca(t: string): string[] {
  const todas = separar(t).split(" ").filter((p) => p && !LIGACAO.has(p)).map(singular);
  const fortes = todas.filter((p) => !EMBALAGEM.has(p));
  return fortes.length > 0 ? fortes : todas;
}

export function rotuloDoProduto(p: ProdutoBuscado): string {
  return p.marca && !separar(p.nome).includes(separar(p.marca)) ? `${p.nome} · ${p.marca}` : p.nome;
}

export function buscarProdutos<P extends ProdutoBuscado>(dito: string, produtos: readonly P[]): ResultadoBusca<P> {
  const alvo = separar(dito);
  if (!alvo) return { tipo: "nenhum", achados: [] };
  const codigo = dito.trim();
  const exatos = produtos.filter(
    (p) => separar(p.nome) === alvo || separar(rotuloDoProduto(p)) === alvo || (p.sku && separar(p.sku) === alvo) || p.codigoBarras === codigo || p.codigosBarrasExtras?.includes(codigo),
  );
  if (exatos.length > 0) return { tipo: exatos.length === 1 ? "exato" : "contem", achados: exatos };

  const palavras = palavrasDaBusca(dito);
  const comTexto = produtos.map((p) => ({ p, texto: separar([p.nome, p.marca, p.referencia, p.sku].filter(Boolean).join(" ")) }));
  const porNome = (a: { p: P }, b: { p: P }) => a.p.nome.localeCompare(b.p.nome, "pt-BR", { numeric: true });
  const todos = comTexto.filter((x) => palavras.every((w) => x.texto.includes(w))).sort(porNome);
  if (todos.length > 0) return { tipo: "contem", achados: todos.map((x) => x.p) };

  // Nada tem tudo: oferece quem tem ao menos uma palavra de verdade (medida e número soltos não contam).
  const importantes = palavras.filter((w) => w.length >= 4 && !/\d/.test(w));
  const parciais = comTexto
    .map((x) => ({ ...x, comuns: importantes.filter((w) => x.texto.split(" ").some((t) => t.startsWith(w))).length }))
    .filter((x) => x.comuns > 0)
    .sort((a, b) => b.comuns - a.comuns || porNome(a, b));
  return parciais.length > 0 ? { tipo: "parcial", achados: parciais.map((x) => x.p) } : { tipo: "nenhum", achados: [] };
}

export const MAX_OPCOES = 8;
export const letra = (i: number) => String.fromCharCode(97 + i);

/** Lista com letras (os itens da compra já usam números). Onde entra material, termina em cadastrar um novo. */
export function opcoesDeProduto(rotulos: readonly string[], { recuo = "", novo = true }: { recuo?: string; novo?: boolean } = {}): string[] {
  const mostrados = rotulos.slice(0, MAX_OPCOES);
  return [
    ...mostrados.map((r, i) => `${recuo}${letra(i)}) ${r}`),
    ...(novo ? [`${recuo}${letra(mostrados.length)}) Cadastrar produto novo`] : []),
    ...(rotulos.length > MAX_OPCOES ? [`${recuo}… e mais ${rotulos.length - MAX_OPCOES}: diga a marca, o tipo ou o tamanho para filtrar`] : []),
  ];
}
