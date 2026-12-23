// Gerador mínimo de PDF (A4, texto e linhas, fontes padrão do leitor), sem dependência: serve a documentos simples, como o orçamento.

/** Larguras das letras (milésimos do corpo), dos caracteres 32 a 126, das fontes padrão Helvetica e Helvetica-Bold. */
const NORMAL = "278 278 355 556 556 889 667 191 333 333 389 584 278 333 278 278 556 556 556 556 556 556 556 556 556 556 278 278 584 584 584 556 1015 667 667 722 722 667 611 778 722 278 500 667 556 833 722 778 667 778 722 667 611 722 667 944 667 667 611 278 278 278 469 556 333 556 556 500 556 556 278 556 556 222 222 500 222 833 556 556 556 556 333 500 278 556 500 722 500 500 500 334 260 334 584".split(" ").map(Number);
const NEGRITO = "278 333 474 556 556 889 722 238 333 333 389 584 278 333 278 278 556 556 556 556 556 556 556 556 556 556 333 333 584 584 584 611 975 722 722 722 722 667 611 778 722 278 556 722 611 833 722 778 667 778 722 667 611 722 667 944 667 667 611 333 278 333 584 556 333 556 611 556 611 556 333 611 611 278 278 556 278 889 611 611 611 611 389 556 333 611 556 778 556 556 500 389 280 389 584".split(" ").map(Number);

export const PAGINA = { largura: 595, altura: 842, margem: 48 } as const;

/** Troca o que a fonte padrão não tem (emoji, setas) por "?" e normaliza espaços, aspas e traços. */
export function textoSeguro(t: string): string {
  return t
    .normalize("NFC")
    .replace(/[\u00a0\u2007\u202f\t]/g, " ")
    .replace(/[\u2010-\u2015\u2212]/g, "-")
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201c\u201d]/g, '"')
    .replace(/\u2022/g, "\u00b7")
    .replace(/\u2026/g, "...")
    .replace(/[^\n\x20-\x7e\u00a1-\u00ff]/gu, "?");
}

export function larguraDoTexto(t: string, tamanho: number, negrito = false): number {
  const tabela = negrito ? NEGRITO : NORMAL;
  let soma = 0;
  for (const letra of textoSeguro(t)) soma += tabela[letra.normalize("NFD").charCodeAt(0) - 32] ?? 556;
  return (soma * tamanho) / 1000;
}

/** Quebra em linhas que cabem na largura; palavra maior que a linha é cortada. */
export function quebrarTexto(t: string, tamanho: number, largura: number, negrito = false): string[] {
  const linhas: string[] = [];
  for (const paragrafo of textoSeguro(t).split("\n")) {
    let atual = "";
    for (let palavra of paragrafo.split(" ").filter(Boolean)) {
      const junto = atual ? `${atual} ${palavra}` : palavra;
      if (larguraDoTexto(junto, tamanho, negrito) <= largura) {
        atual = junto;
        continue;
      }
      if (atual) linhas.push(atual);
      while (palavra.length > 1 && larguraDoTexto(palavra, tamanho, negrito) > largura) {
        let n = palavra.length - 1;
        while (n > 1 && larguraDoTexto(palavra.slice(0, n), tamanho, negrito) > largura) n--;
        linhas.push(palavra.slice(0, n));
        palavra = palavra.slice(n);
      }
      atual = palavra;
    }
    linhas.push(atual);
  }
  return linhas;
}

interface OpcoesTexto {
  tamanho?: number;
  negrito?: boolean;
  /** Com "direita", x é a borda direita; com "centro", o meio. */
  alinhar?: "esquerda" | "direita" | "centro";
}

export class Pdf {
  private paginas: string[][] = [[]];
  /** Distância do topo da página, em pontos. */
  y: number = PAGINA.margem;

  novaPagina(): void {
    this.paginas.push([]);
    this.y = PAGINA.margem;
  }

  /** Garante espaço para o próximo bloco; sem espaço, abre outra página. Devolve true se abriu. */
  reservar(altura: number): boolean {
    if (this.y + altura <= PAGINA.altura - PAGINA.margem) return false;
    this.novaPagina();
    return true;
  }

  texto(t: string, x: number, y: number, { tamanho = 10, negrito = false, alinhar = "esquerda" }: OpcoesTexto = {}): void {
    const seguro = textoSeguro(t).replace(/\n/g, " ");
    const w = alinhar === "esquerda" ? 0 : larguraDoTexto(seguro, tamanho, negrito);
    const inicio = alinhar === "direita" ? x - w : alinhar === "centro" ? x - w / 2 : x;
    const escapado = seguro.replace(/[\\()]/g, "\\$&");
    this.paginas.at(-1)!.push(`BT /${negrito ? "F2" : "F1"} ${tamanho} Tf ${inicio.toFixed(2)} ${(PAGINA.altura - y).toFixed(2)} Td (${escapado}) Tj ET`);
  }

  linha(x1: number, x2: number, y: number, espessura = 0.5): void {
    const h = (PAGINA.altura - y).toFixed(2);
    this.paginas.at(-1)!.push(`${espessura} w ${x1.toFixed(2)} ${h} m ${x2.toFixed(2)} ${h} l S`);
  }

  gerar(titulo: string): Buffer {
    const objetos: string[] = ["<< /Type /Catalog /Pages 2 0 R >>"];
    const n = this.paginas.length;
    const ids = this.paginas.map((_, i) => 6 + i * 2);
    objetos.push(`<< /Type /Pages /Count ${n} /Kids [${ids.map((i) => `${i} 0 R`).join(" ")}] >>`);
    for (const fonte of ["Helvetica", "Helvetica-Bold"]) objetos.push(`<< /Type /Font /Subtype /Type1 /BaseFont /${fonte} /Encoding /WinAnsiEncoding >>`);
    objetos.push(`<< /Title (${textoSeguro(titulo).replace(/[\\()]/g, "\\$&")}) >>`);
    this.paginas.forEach((comandos, i) => {
      const conteudo = comandos.join("\n");
      objetos.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PAGINA.largura} ${PAGINA.altura}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${ids[i]! + 1} 0 R >>`);
      objetos.push(`<< /Length ${conteudo.length} >>\nstream\n${conteudo}\nendstream`);
    });
    // Tudo em latin1: um caractere é um byte, então o tamanho do texto é a posição no arquivo.
    let saida = "%PDF-1.4\n%\u00e2\u00e3\u00cf\u00d3\n";
    const posicoes = objetos.map((o, i) => {
      const inicio = saida.length;
      saida += `${i + 1} 0 obj\n${o}\nendobj\n`;
      return inicio;
    });
    const xref = saida.length;
    saida += `xref\n0 ${objetos.length + 1}\n0000000000 65535 f \n${posicoes.map((p) => `${String(p).padStart(10, "0")} 00000 n \n`).join("")}`;
    saida += `trailer\n<< /Size ${objetos.length + 1} /Root 1 0 R /Info 5 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
    return Buffer.from(saida, "latin1");
  }
}
