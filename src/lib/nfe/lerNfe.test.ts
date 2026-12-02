import assert from "node:assert/strict";
import { test } from "node:test";
import { lerNfe } from "./lerNfe";
import { ErroXml, lerXml } from "./xml";

const CHAVE = "33261112345678000199550010000141451000141451";

const NOTA = `<?xml version="1.0" encoding="UTF-8"?>
<nfeProc xmlns="http://www.portalfiscal.inf.br/nfe" versao="4.00">
  <NFe>
    <infNFe Id="NFe${CHAVE}" versao="4.00">
      <ide><cUF>33</cUF><nNF>14145</nNF><serie>1</serie><dhEmi>2026-11-30T10:15:00-03:00</dhEmi></ide>
      <emit>
        <CNPJ>12345678000199</CNPJ><xNome>FOUR DISTRIBUIDORA LTDA</xNome><xFant>Four</xFant>
        <enderEmit><xLgr>Rua A &amp; B</xLgr><nro>10</nro><xBairro>Centro</xBairro><xMun>Duque de Caxias</xMun><UF>RJ</UF><CEP>25000000</CEP><fone>2133334444</fone></enderEmit>
      </emit>
      <det nItem="1">
        <prod>
          <cProd>112790095</cProd><cEAN>7891234567895</cEAN><xProd>PISO CERAL POLIDADO BLEU 84 X 84 CX 2,82 MT</xProd>
          <NCM>69072100</NCM><uCom>MT</uCom><qCom>135.3600</qCom><vUnCom>29.0900000000</vUnCom><vProd>3937.62</vProd><cEANTrib>SEM GTIN</cEANTrib>
        </prod>
      </det>
      <det nItem="2">
        <prod>
          <cProd>X1</cProd><cEAN>SEM GTIN</cEAN><xProd><![CDATA[ARGAMASSA <AC-III> 20KG]]></xProd><NCM>32141010</NCM>
          <uCom>CX</uCom><qCom>2.0000</qCom><vUnCom>10.00</vUnCom><vProd>20.00</vProd><vDesc>2.00</vDesc>
        </prod>
      </det>
      <total><ICMSTot><vProd>3957.62</vProd><vFrete>0.00</vFrete><vSeg>0.00</vSeg><vDesc>2.00</vDesc><vOutro>0.00</vOutro><vNF>4097.09</vNF></ICMSTot></total>
      <cobr>
        <fat><nFat>14145</nFat><vOrig>4097.09</vOrig></fat>
        <dup><nDup>001</nDup><dVenc>2026-12-30</dVenc><vDup>2000.00</vDup></dup>
        <dup><nDup>002</nDup><dVenc>2027-01-30</dVenc><vDup>2097.09</vDup></dup>
      </cobr>
    </infNFe>
    <infNFeSupl><qrCode>x</qrCode></infNFeSupl>
  </NFe>
  <protNFe><infProt><chNFe>${CHAVE}</chNFe></infProt></protNFe>
</nfeProc>`;

test("lê cabeçalho, emitente e endereço da nota", () => {
  const n = lerNfe(NOTA);
  assert.equal(n.chaveAcesso, CHAVE);
  assert.equal(n.numeroNf, "14145");
  assert.equal(n.serie, "1");
  assert.equal(n.dataEmissao, "2026-11-30");
  assert.equal(n.fornecedorNome, "FOUR DISTRIBUIDORA LTDA");
  assert.equal(n.fornecedorDocumento, "12345678000199");
  assert.equal(n.fornecedorEndereco.logradouro, "Rua A & B");
  assert.equal(n.fornecedorEndereco.cep, "25000000");
  assert.equal(n.fornecedorTelefone, "2133334444");
});

test("lê os itens: código, código de barras, unidade, quantidade, valores e desconto (total já líquido)", () => {
  const { itens } = lerNfe(NOTA);
  assert.equal(itens.length, 2);
  assert.deepEqual(
    { c: itens[0].codigoFornecedor, ean: itens[0].codigoBarras, un: itens[0].unidade, q: itens[0].quantidade, vu: itens[0].valorUnitario, t: itens[0].valorTotal },
    { c: "112790095", ean: "7891234567895", un: "MT", q: 135.36, vu: 29.09, t: 3937.62 },
  );
  assert.equal(itens[1].descricao, "ARGAMASSA <AC-III> 20KG");
  assert.equal(itens[1].codigoBarras, "", "SEM GTIN não é código de barras");
  assert.equal(itens[1].desconto, 2);
  assert.equal(itens[1].valorTotal, 18);
});

test("totais: o que a nota soma além dos produtos vai para outras despesas, e as parcelas vêm da cobrança", () => {
  const n = lerNfe(NOTA);
  assert.equal(n.valorProdutos, 3955.62);
  assert.equal(n.valorTotalNota, 4097.09);
  assert.equal(n.outrasDespesas, 141.47);
  assert.equal(Math.round((n.valorProdutos + n.frete + n.seguro + n.outrasDespesas) * 100), 409709);
  assert.deepEqual(n.parcelas, [
    { valor: 2000, dataVencimento: "2026-12-30" },
    { valor: 2097.09, dataVencimento: "2027-01-30" },
  ]);
});

test("recusa o que não é nota: XML qualquer, texto solto, vazio e marcas sem fechar", () => {
  assert.throws(() => lerNfe("<pedido><item/></pedido>"), ErroXml);
  assert.throws(() => lerNfe("isto não é xml"), ErroXml);
  assert.throws(() => lerNfe(""), ErroXml);
  assert.throws(() => lerXml("<a><b></a>"), ErroXml);
  assert.throws(() => lerXml("<a>"), ErroXml);
});

test("DOCTYPE com entidade externa é ignorado, nunca resolvido (sem XXE)", () => {
  const xml = `<?xml version="1.0"?><!DOCTYPE foo [<!ENTITY xxe SYSTEM "file:///etc/passwd">]><a>&xxe;</a>`;
  const no = lerXml(xml);
  assert.equal(no.texto, "&xxe;");
});

test("limita o tamanho e a profundidade", () => {
  assert.throws(() => lerXml(`<a>${"x".repeat(5 * 1024 * 1024 + 1)}</a>`), ErroXml);
  assert.throws(() => lerXml("<a>".repeat(100) + "</a>".repeat(100)), ErroXml);
});
