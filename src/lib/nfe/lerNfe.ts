import { achar, ErroXml, filhos, lerXml, textoDe, type NoXml } from "./xml";

// Converte o XML de uma NF-e (layout 4.00, o que o fornecedor envia) nos dados da compra. Só LÊ: o servidor confere e
// recalcula tudo de novo ao gravar. Não valida a assinatura digital (isso é da Receita), então o XML vale como uma
// digitação: quem importa confere na tela antes de efetivar.

export interface ItemNfe {
  codigoFornecedor: string;
  /** GTIN/EAN do produto, só dígitos; vazio quando a nota diz "SEM GTIN". */
  codigoBarras: string;
  descricao: string;
  ncm: string;
  unidade: string;
  quantidade: number;
  valorUnitario: number;
  desconto: number;
  valorTotal: number;
}

export interface ParcelaNfe {
  valor: number;
  dataVencimento: string;
}

export interface DadosNfe {
  chaveAcesso: string;
  numeroNf: string;
  serie: string;
  /** AAAA-MM-DD */
  dataEmissao: string;
  fornecedorNome: string;
  fornecedorFantasia: string;
  /** CNPJ ou CPF do emitente, só dígitos. */
  fornecedorDocumento: string;
  fornecedorTelefone: string;
  fornecedorEmail: string;
  fornecedorEndereco: { cep: string; logradouro: string; numero: string; complemento: string; bairro: string; cidade: string; estado: string };
  itens: ItemNfe[];
  frete: number;
  seguro: number;
  /** Outras despesas + o que a nota soma além dos produtos (IPI, substituição tributária…), para o total fechar com o da nota. */
  outrasDespesas: number;
  valorProdutos: number;
  valorTotalNota: number;
  parcelas: ParcelaNfe[];
}

const arred = (v: number) => Math.round(v * 100 + 1e-6) / 100;
const numero = (t: string) => {
  const n = Number(t.replace(",", "."));
  return Number.isFinite(n) ? n : 0;
};
const soDigitos = (t: string) => t.replace(/\D/g, "");

function dataIso(valor: string): string {
  const m = /^(\d{4}-\d{2}-\d{2})/.exec(valor.trim());
  return m ? m[1] : "";
}

/** "SEM GTIN" e códigos que não são EAN/GTIN (8, 12, 13 ou 14 dígitos) viram vazio. */
function gtin(valor: string): string {
  const d = soDigitos(valor);
  return [8, 12, 13, 14].includes(d.length) && !/^0+$/.test(d) ? d : "";
}

export function lerNfe(xml: string): DadosNfe {
  const raiz: NoXml = lerXml(xml);
  const inf = raiz.nome === "infNFe" ? raiz : achar(raiz, "infNFe");
  if (!inf) throw new ErroXml("Este arquivo não é o XML de uma nota fiscal (NF-e).");

  const ide = achar(inf, "ide");
  const emit = achar(inf, "emit");
  const total = achar(achar(inf, "total"), "ICMSTot");
  if (!ide || !emit || !total) throw new ErroXml("O XML da nota está incompleto (faltam emitente, identificação ou totais).");

  const chaveDoId = /(\d{44})/.exec(inf.atributos.Id ?? "")?.[1] ?? "";
  const chaveAcesso = chaveDoId || textoDe(raiz, "chNFe");

  const itens: ItemNfe[] = filhos(inf, "det").map((det) => {
    const prod = achar(det, "prod");
    if (!prod) throw new ErroXml("Um item da nota está sem os dados do produto.");
    const quantidade = numero(textoDe(prod, "qCom"));
    const valorUnitario = numero(textoDe(prod, "vUnCom"));
    const desconto = numero(textoDe(prod, "vDesc"));
    const valorProduto = numero(textoDe(prod, "vProd"));
    return {
      codigoFornecedor: textoDe(prod, "cProd"),
      codigoBarras: gtin(textoDe(prod, "cEAN")) || gtin(textoDe(prod, "cEANTrib")),
      descricao: textoDe(prod, "xProd"),
      ncm: textoDe(prod, "NCM"),
      unidade: textoDe(prod, "uCom"),
      quantidade,
      valorUnitario,
      desconto,
      // O total do item no sistema já vem sem o desconto (quantidade × valor − desconto).
      valorTotal: arred(valorProduto - desconto),
    };
  });
  if (itens.length === 0) throw new ErroXml("A nota não tem itens.");

  const frete = numero(textoDe(total, "vFrete"));
  const seguro = numero(textoDe(total, "vSeg"));
  const valorProdutos = arred(itens.reduce((s, i) => s + i.valorTotal, 0));
  const valorTotalNota = numero(textoDe(total, "vNF"));
  // O que a nota cobra além de produtos, frete e seguro (outras despesas, IPI, ICMS ST…) entra em "outras despesas".
  const outrasDespesas = Math.max(0, arred(valorTotalNota - valorProdutos - frete - seguro));

  const ender = achar(emit, "enderEmit");
  const parcelas: ParcelaNfe[] = filhos(achar(inf, "cobr"), "dup")
    .map((d) => ({ valor: numero(textoDe(d, "vDup")), dataVencimento: dataIso(textoDe(d, "dVenc")) }))
    .filter((p) => p.valor > 0 && p.dataVencimento);

  return {
    chaveAcesso,
    numeroNf: textoDe(ide, "nNF"),
    serie: textoDe(ide, "serie"),
    dataEmissao: dataIso(textoDe(ide, "dhEmi")) || dataIso(textoDe(ide, "dEmi")),
    fornecedorNome: textoDe(emit, "xNome"),
    fornecedorFantasia: textoDe(emit, "xFant"),
    fornecedorDocumento: soDigitos(textoDe(emit, "CNPJ") || textoDe(emit, "CPF")),
    fornecedorTelefone: soDigitos(textoDe(ender, "fone")),
    fornecedorEmail: textoDe(emit, "email"),
    fornecedorEndereco: {
      cep: soDigitos(textoDe(ender, "CEP")),
      logradouro: textoDe(ender, "xLgr"),
      numero: textoDe(ender, "nro"),
      complemento: textoDe(ender, "xCpl"),
      bairro: textoDe(ender, "xBairro"),
      cidade: textoDe(ender, "xMun"),
      estado: textoDe(ender, "UF"),
    },
    itens,
    frete,
    seguro,
    outrasDespesas,
    valorProdutos,
    valorTotalNota,
    parcelas,
  };
}
