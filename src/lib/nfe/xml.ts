// Leitor mínimo de XML, só para o que a NF-e precisa (marcas, atributos, texto, CDATA, entidades básicas).
// Escrito à mão de propósito: não resolve DOCTYPE nem entidades externas (nada de XXE), não depende de pacote e roda
// igual no navegador e no servidor. Limita tamanho e profundidade para um arquivo malicioso não travar a tela.

export interface NoXml {
  nome: string;
  atributos: Record<string, string>;
  filhos: NoXml[];
  texto: string;
}

export const TAMANHO_MAXIMO_XML = 5 * 1024 * 1024;
const PROFUNDIDADE_MAXIMA = 60;

export class ErroXml extends Error {}

const ENTIDADES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };

function decodificar(texto: string): string {
  return texto.replace(/&(#x[0-9a-fA-F]+|#[0-9]+|[a-zA-Z]+);/g, (inteiro, nome: string) => {
    if (nome[0] === "#") {
      const codigo = nome[1] === "x" ? parseInt(nome.slice(2), 16) : parseInt(nome.slice(1), 10);
      return Number.isFinite(codigo) && codigo > 0 && codigo < 0x110000 ? String.fromCodePoint(codigo) : "";
    }
    return ENTIDADES[nome] ?? inteiro;
  });
}

const semPrefixo = (nome: string) => nome.slice(nome.indexOf(":") + 1);

function lerAtributos(trecho: string): Record<string, string> {
  const atributos: Record<string, string> = {};
  const regex = /([^\s=/>]+)\s*=\s*("([^"]*)"|'([^']*)')/g;
  let m: RegExpExecArray | null;
  while ((m = regex.exec(trecho))) {
    const nome = m[1];
    if (nome === "xmlns" || nome.startsWith("xmlns:")) continue;
    atributos[semPrefixo(nome)] = decodificar(m[3] ?? m[4] ?? "");
  }
  return atributos;
}

/** Lê o XML e devolve a marca raiz. Lança ErroXml se não for um XML bem formado. */
export function lerXml(entrada: string): NoXml {
  if (entrada.length > TAMANHO_MAXIMO_XML) throw new ErroXml("O arquivo é grande demais para ser uma nota fiscal.");
  const texto = entrada.replace(/^﻿/, "");
  const raiz: NoXml = { nome: "#raiz", atributos: {}, filhos: [], texto: "" };
  const pilha: NoXml[] = [raiz];
  let i = 0;

  while (i < texto.length) {
    const abre = texto.indexOf("<", i);
    const atual = pilha[pilha.length - 1];
    if (abre === -1) {
      atual.texto += decodificar(texto.slice(i));
      break;
    }
    if (abre > i) atual.texto += decodificar(texto.slice(i, abre));

    if (texto.startsWith("<!--", abre)) {
      const fim = texto.indexOf("-->", abre + 4);
      if (fim === -1) throw new ErroXml("XML incompleto.");
      i = fim + 3;
    } else if (texto.startsWith("<![CDATA[", abre)) {
      const fim = texto.indexOf("]]>", abre + 9);
      if (fim === -1) throw new ErroXml("XML incompleto.");
      atual.texto += texto.slice(abre + 9, fim);
      i = fim + 3;
    } else if (texto.startsWith("<?", abre)) {
      const fim = texto.indexOf("?>", abre + 2);
      if (fim === -1) throw new ErroXml("XML incompleto.");
      i = fim + 2;
    } else if (texto.startsWith("<!", abre)) {
      // DOCTYPE e declarações: ignoradas por inteiro (sem entidades), inclusive um subconjunto interno entre colchetes.
      let nivel = 0;
      let j = abre + 2;
      for (; j < texto.length; j++) {
        if (texto[j] === "[") nivel++;
        else if (texto[j] === "]") nivel--;
        else if (texto[j] === ">" && nivel <= 0) break;
      }
      if (j >= texto.length) throw new ErroXml("XML incompleto.");
      i = j + 1;
    } else if (texto.startsWith("</", abre)) {
      const fim = texto.indexOf(">", abre);
      if (fim === -1) throw new ErroXml("XML incompleto.");
      const nome = semPrefixo(texto.slice(abre + 2, fim).trim());
      if (pilha.length <= 1 || atual.nome !== nome) throw new ErroXml("XML mal formado.");
      pilha.pop();
      i = fim + 1;
    } else {
      const fim = texto.indexOf(">", abre);
      if (fim === -1) throw new ErroXml("XML incompleto.");
      let miolo = texto.slice(abre + 1, fim);
      const autoFecha = miolo.endsWith("/");
      if (autoFecha) miolo = miolo.slice(0, -1);
      const espaco = miolo.search(/\s/);
      const nomeCru = espaco === -1 ? miolo : miolo.slice(0, espaco);
      if (!nomeCru) throw new ErroXml("XML mal formado.");
      const no: NoXml = { nome: semPrefixo(nomeCru), atributos: espaco === -1 ? {} : lerAtributos(miolo.slice(espaco)), filhos: [], texto: "" };
      atual.filhos.push(no);
      if (!autoFecha) {
        if (pilha.length > PROFUNDIDADE_MAXIMA) throw new ErroXml("XML aninhado demais.");
        pilha.push(no);
      }
      i = fim + 1;
    }
  }
  if (pilha.length !== 1) throw new ErroXml("XML incompleto.");
  const principal = raiz.filhos[0];
  if (!principal) throw new ErroXml("O arquivo está vazio.");
  return principal;
}

/** Primeiro descendente com este nome (busca em profundidade), ou undefined. */
export function achar(no: NoXml | undefined, nome: string): NoXml | undefined {
  if (!no) return undefined;
  for (const f of no.filhos) {
    if (f.nome === nome) return f;
    const dentro = achar(f, nome);
    if (dentro) return dentro;
  }
  return undefined;
}

/** Filhos diretos com este nome. */
export function filhos(no: NoXml | undefined, nome: string): NoXml[] {
  return no ? no.filhos.filter((f) => f.nome === nome) : [];
}

/** Texto de um descendente, aparado ("" se não existir). */
export function textoDe(no: NoXml | undefined, nome: string): string {
  return achar(no, nome)?.texto.trim() ?? "";
}
