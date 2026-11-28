import { readdir, readFile, stat, writeFile } from "node:fs/promises";
import { extname, join } from "node:path";
import { AnthropicVisionProvider } from "../src/services/ai/providers/anthropicProvider";
import type { ResultadoExtracao, SolicitacaoExtracao } from "../src/types";

// Compara modelos na leitura de notas e comprovantes com fotos REAIS (custa dinheiro: cada foto passa por cada modelo).
// Não usa banco nem WhatsApp: chama o mesmo leitor da captura e da foto do WhatsApp (AnthropicVisionProvider), com o
// mesmo prompt e o mesmo esquema, trocando só o modelo.
//
//   yarn comparar:modelos-nota <pasta-com-fotos> [--modelos claude-sonnet-5,claude-haiku-5-5]
//
// Gabarito opcional: <pasta>/gabarito.json com o que está escrito em cada foto, para pontuar sem olhar foto por foto:
//   { "nota-1.jpg": { "valor": 1234.5, "data": "2026-11-10", "cnpj": "12.345.678/0001-99", "itens": 7 } }
// Sem gabarito, o script mostra lado a lado o que cada modelo leu e confere se a soma dos itens bate com o total.
// O resultado completo vai para <pasta>/comparacao-<data>.json.

const PRECO_POR_MILHAO: Record<string, { entrada: number; saida: number }> = {
  // Preços de tabela da Anthropic (US$ por milhão de tokens) conferidos em 28/11/2026. Modelo fora da tabela: custo "?".
  "claude-sonnet-5": { entrada: 2, saida: 10 },
  "claude-sonnet-5-5": { entrada: 2, saida: 10 },
  "claude-haiku-5-5": { entrada: 0.1, saida: 0.5 },
  "claude-opus-5-5": { entrada: 4, saida: 20 },
};
const TIPOS: Record<string, SolicitacaoExtracao["mimeType"]> = { ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png", ".webp": "image/webp" };
const MAX_BYTES = 5 * 1024 * 1024; // limite da API por imagem

type Gabarito = { valor?: number; data?: string; cnpj?: string; itens?: number };
type Linha = { foto: string; modelo: string; ms: number; custoUsd: number | null; resultado: ResultadoExtracao; acertos: string[]; erros: string[] };

const soDigitos = (t?: string) => (t ?? "").replace(/\D/g, "");
const reais = (v?: number) => (v === undefined ? "—" : v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" }));

function conferir(r: ResultadoExtracao, g: Gabarito | undefined): { acertos: string[]; erros: string[] } {
  const acertos: string[] = [];
  const erros: string[] = [];
  const d = r.dados;
  if (!d) return { acertos, erros: ["sem leitura"] };
  const marcar = (campo: string, ok: boolean) => (ok ? acertos : erros).push(campo);
  if (g?.valor !== undefined) marcar("valor", d.valor !== undefined && Math.abs(d.valor - g.valor) < 0.01);
  if (g?.data !== undefined) marcar("data", d.data === g.data);
  if (g?.cnpj !== undefined) marcar("cnpj", soDigitos(d.cnpjFavorecido) === soDigitos(g.cnpj));
  if (g?.itens !== undefined) marcar("itens", (d.itens?.length ?? 0) === g.itens);
  // Sem gabarito ainda dá para pegar incoerência: itens que não somam o total da nota.
  if (d.itens?.length && d.valor !== undefined) {
    const soma = d.itens.reduce((s, i) => s + (i.valorTotal ?? 0), 0);
    marcar("soma dos itens", Math.abs(soma - d.valor) <= Math.max(0.05, d.valor * 0.01));
  }
  return { acertos, erros };
}

async function main() {
  const args = process.argv.slice(2);
  const pasta = args.find((a) => !a.startsWith("--"));
  const iModelos = args.indexOf("--modelos");
  const modelos = (iModelos >= 0 ? args[iModelos + 1] : "claude-sonnet-5,claude-haiku-5-5").split(",").map((m) => m.trim()).filter(Boolean);
  const chave = process.env.ANTHROPIC_API_KEY;
  if (!pasta) throw new Error("Informe a pasta com as fotos: yarn comparar:modelos-nota <pasta>");
  if (!chave) throw new Error("ANTHROPIC_API_KEY ausente no ambiente.");

  const fotos = (await readdir(pasta)).filter((f) => TIPOS[extname(f).toLowerCase()]).sort();
  if (fotos.length === 0) throw new Error(`Nenhuma foto .jpg, .png ou .webp em ${pasta}.`);
  let gabarito: Record<string, Gabarito> = {};
  try {
    gabarito = JSON.parse(await readFile(join(pasta, "gabarito.json"), "utf-8"));
  } catch {
    console.log("Sem gabarito.json: comparação lado a lado, sem nota de acerto.\n");
  }
  console.log(`${fotos.length} foto(s) × ${modelos.length} modelo(s): ${modelos.join(", ")}\n`);

  const linhas: Linha[] = [];
  for (const foto of fotos) {
    const caminho = join(pasta, foto);
    if ((await stat(caminho)).size > MAX_BYTES) {
      console.log(`${foto}: maior que 5 MB, pulada.`);
      continue;
    }
    const solicitacao: SolicitacaoExtracao = { imagemBase64: (await readFile(caminho)).toString("base64"), mimeType: TIPOS[extname(foto).toLowerCase()] };
    console.log(`── ${foto}${gabarito[foto] ? `  (gabarito: ${reais(gabarito[foto].valor)}, ${gabarito[foto].data ?? "—"})` : ""}`);
    for (const modelo of modelos) {
      const inicio = Date.now();
      const resultado = await new AnthropicVisionProvider(chave, modelo).extrair(solicitacao);
      const ms = Date.now() - inicio;
      const preco = PRECO_POR_MILHAO[modelo];
      const custoUsd = preco && resultado.uso ? (resultado.uso.entrada * preco.entrada + resultado.uso.saida * preco.saida) / 1e6 : null;
      const { acertos, erros } = conferir(resultado, gabarito[foto]);
      linhas.push({ foto, modelo, ms, custoUsd, resultado, acertos, erros });
      const d = resultado.dados;
      const leitura = d
        ? `${reais(d.valor)} · ${d.data ?? "sem data"} · ${d.favorecido ?? "sem favorecido"} · CNPJ ${d.cnpjFavorecido ?? "—"} · ${d.itens?.length ?? 0} itens · confiança ${d.confiancaExtracao}`
        : `ERRO: ${resultado.erro}`;
      const nota = acertos.length + erros.length > 0 ? `  ✔ ${acertos.join(", ") || "—"}  ✘ ${erros.join(", ") || "—"}` : "";
      console.log(`   ${modelo.padEnd(20)} ${(ms / 1000).toFixed(1).padStart(5)} s  ${custoUsd === null ? "   ?" : `US$ ${custoUsd.toFixed(4)}`}  ${leitura}${nota}`);
    }
  }

  console.log("\nResumo por modelo");
  for (const modelo of modelos) {
    const l = linhas.filter((x) => x.modelo === modelo);
    const acertos = l.reduce((s, x) => s + x.acertos.length, 0);
    const conferidos = l.reduce((s, x) => s + x.acertos.length + x.erros.length, 0);
    const falhas = l.filter((x) => !x.resultado.sucesso).length;
    const custo = l.every((x) => x.custoUsd !== null) ? l.reduce((s, x) => s + (x.custoUsd ?? 0), 0) : null;
    const tempos = l.map((x) => x.ms).sort((a, b) => a - b);
    const mediana = tempos.length ? tempos[Math.floor(tempos.length / 2)] / 1000 : 0;
    console.log(
      `   ${modelo.padEnd(20)} acertos ${conferidos ? `${acertos}/${conferidos} (${Math.round((acertos / conferidos) * 100)}%)` : "—"} · falhas ${falhas}/${l.length} · ` +
        `mediana ${mediana.toFixed(1)} s · custo ${custo === null ? "?" : `US$ ${custo.toFixed(4)} (US$ ${(custo / Math.max(l.length, 1)).toFixed(4)} por foto)`}`,
    );
  }
  const arquivo = join(pasta, `comparacao-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, "-")}.json`);
  await writeFile(arquivo, JSON.stringify(linhas, null, 2));
  console.log(`\nDetalhe completo: ${arquivo}`);
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
