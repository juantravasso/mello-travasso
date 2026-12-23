import { formatarCpfCnpj } from "@/lib/documento";
import { formatarData, formatarMoeda } from "@/lib/formatadores";
import { PAGINA, Pdf, quebrarTexto } from "@/lib/pdf";
import type { OrcamentoDetalhado } from "@/types/orcamento";
import { totaisDoOrcamento, totalDaLinha } from "./orcamento";

// O orçamento em PDF para o WhatsApp: o mesmo conteúdo da folha impressa da tela (FolhaOrcamento.tsx).

const ESQ = PAGINA.margem;
const DIR = PAGINA.largura - PAGINA.margem;
const COL = { qtde: 355, unitario: 450 };

export const nomeDoPdf = (o: Pick<OrcamentoDetalhado, "numero">) => `Orcamento-${o.numero}.pdf`;

export function orcamentoEmPdf(o: OrcamentoDetalhado): Buffer {
  const pdf = new Pdf();
  const paragrafo = (t: string, opcoes: { tamanho?: number; negrito?: boolean; largura?: number } = {}) => {
    const tamanho = opcoes.tamanho ?? 10;
    for (const l of quebrarTexto(t, tamanho, opcoes.largura ?? DIR - ESQ, opcoes.negrito)) {
      pdf.reservar(tamanho + 4);
      pdf.y += tamanho + 4;
      pdf.texto(l, ESQ, pdf.y, { tamanho, negrito: opcoes.negrito });
    }
  };

  const topo = pdf.y;
  pdf.texto(`Orçamento nº ${o.numero}`, DIR, topo + 18, { tamanho: 14, negrito: true, alinhar: "direita" });
  pdf.texto(`Data: ${formatarData(o.data)}`, DIR, topo + 34, { alinhar: "direita" });
  pdf.texto(`Válido até: ${formatarData(o.validadeAte)}`, DIR, topo + 48, { alinhar: "direita" });
  paragrafo(o.empresa.nome, { tamanho: 14, negrito: true, largura: 320 });
  for (const l of [formatarCpfCnpj(o.empresa.documento), o.empresa.endereco, [o.empresa.telefone, o.empresa.email].filter(Boolean).join(" · ")]) if (l) paragrafo(l, { largura: 320 });
  pdf.y = Math.max(pdf.y, topo + 48) + 10;
  pdf.linha(ESQ, DIR, pdf.y, 1.2);
  pdf.y += 6;

  paragrafo(`Cliente: ${o.clienteNome} · ${formatarCpfCnpj(o.clienteDocumento)}`);
  paragrafo(`Serviço: ${o.titulo}`);
  if (o.endereco) paragrafo(`Local: ${o.endereco}`);

  for (const tipo of ["servico", "material"] as const) {
    const itens = o.itens.filter((i) => i.tipo === tipo);
    if (itens.length === 0) continue;
    const cabecalho = () => {
      pdf.y += 24;
      pdf.texto(tipo === "servico" ? "Serviços" : "Materiais", ESQ, pdf.y, { negrito: true });
      pdf.texto("Qtde", COL.qtde, pdf.y, { negrito: true, alinhar: "direita" });
      pdf.texto("Valor unitário", COL.unitario, pdf.y, { negrito: true, alinhar: "direita" });
      pdf.texto("Total", DIR, pdf.y, { negrito: true, alinhar: "direita" });
      pdf.y += 5;
      pdf.linha(ESQ, DIR, pdf.y);
    };
    pdf.reservar(60);
    cabecalho();
    for (const i of itens) {
      const linhas = quebrarTexto(i.descricao, 10, 235);
      if (pdf.reservar(Math.min(linhas.length, 40) * 13 + 8)) cabecalho();
      pdf.y += 14;
      pdf.texto(`${i.quantidade.toLocaleString("pt-BR")} ${i.unidade ?? ""}`.trim(), COL.qtde, pdf.y, { alinhar: "direita" });
      pdf.texto(formatarMoeda(i.valorUnitario), COL.unitario, pdf.y, { alinhar: "direita" });
      pdf.texto(formatarMoeda(totalDaLinha(i)), DIR, pdf.y, { alinhar: "direita" });
      linhas.forEach((l, n) => {
        if (n > 0) pdf.y += 13;
        pdf.texto(l, ESQ, pdf.y);
      });
      pdf.y += 5;
      pdf.linha(ESQ, DIR, pdf.y, 0.25);
    }
  }

  pdf.reservar(70);
  pdf.y += 10;
  const valor = (rotulo: string, v: string, negrito = false) => {
    pdf.y += negrito ? 18 : 14;
    pdf.texto(rotulo, 360, pdf.y, { negrito, tamanho: negrito ? 12 : 10 });
    pdf.texto(v, DIR, pdf.y, { negrito, tamanho: negrito ? 12 : 10, alinhar: "direita" });
  };
  if (o.desconto > 0) {
    valor("Subtotal", formatarMoeda(totaisDoOrcamento(o.itens, o.desconto).subtotal));
    valor("Desconto", `- ${formatarMoeda(o.desconto)}`);
    pdf.y += 5;
    pdf.linha(360, DIR, pdf.y);
  }
  valor("Total", formatarMoeda(o.total), true);
  pdf.y += 12;

  if (o.condicoes) paragrafo(`Condições de pagamento: ${o.condicoes}`);
  if (o.prazo) paragrafo(`Prazo: ${o.prazo}`);
  if (o.observacao) paragrafo(o.observacao);

  pdf.reservar(80);
  pdf.y += 60;
  const meio = PAGINA.largura / 2;
  const assinatura = (t: string, x1: number, x2: number) => {
    pdf.linha(x1, x2, pdf.y);
    quebrarTexto(t, 9, x2 - x1)
      .slice(0, 2)
      .forEach((l, n) => pdf.texto(l, (x1 + x2) / 2, pdf.y + 12 + n * 11, { tamanho: 9, alinhar: "centro" }));
  };
  assinatura(o.empresa.nome, ESQ, meio - 15);
  assinatura(`De acordo: ${o.clienteNome}`, meio + 15, DIR);
  return pdf.gerar(`Orçamento ${o.numero}`);
}
