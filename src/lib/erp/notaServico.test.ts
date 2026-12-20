import assert from "node:assert/strict";
import { test } from "node:test";
import { dataHoraDeEmissao, lerResposta, montarDps } from "./notaServico";

const base = {
  emitidaEm: new Date("2026-12-20T02:00:00Z"),
  serie: 1,
  numeroDps: 7,
  dataCompetencia: "2026-12-19",
  prestador: { cnpj: "11.222.333/0001-81", inscricaoMunicipal: "123", regimeTributario: "1", codigoMunicipio: 3301702 },
  tomador: { documento: "123.456.789-09", nome: "Ana" },
  codigoMunicipioServico: 3301702,
  codigoServico: "070201",
  descricao: "Pintura",
  valorCentavos: 123_450,
  issRetido: false,
  percentualTributos: 6,
};

test("DPS de empresa do Simples para CPF", () => {
  const d = montarDps(base);
  assert.equal(d.data_emissao, "2026-12-19T22:59:00-0300");
  assert.deepEqual([d.cnpj_prestador, d.cpf_tomador, d.cnpj_tomador, d.valor_servico], ["11222333000181", "12345678909", undefined, 1234.5]);
  assert.deepEqual([d.codigo_opcao_simples_nacional, d.regime_tributario_simples_nacional, d.tipo_retencao_iss, d.consumidor_final], [3, 1, 1, 1]);
  assert.ok(!("email_tomador" in d));
});

test("MEI não manda regime nem percentual; CNPJ e ISS retido", () => {
  const d = montarDps({ ...base, prestador: { ...base.prestador, regimeTributario: "4" }, tomador: { documento: "11222333000181", nome: "X" }, issRetido: true });
  assert.deepEqual([d.codigo_opcao_simples_nacional, d.regime_tributario_simples_nacional, d.percentual_total_tributos_simples_nacional, d.tipo_retencao_iss], [2, undefined, undefined, 2]);
  assert.equal(d.cnpj_tomador, "11222333000181");
});

test("resposta do emissor: sem resposta é incerta, erro é rejeição, autorizada traz os links", () => {
  assert.equal(lerResposta(0, null, "h").status, "incerta");
  assert.equal(lerResposta(502, {}, "h").status, "incerta");
  assert.equal(lerResposta(422, { codigo: "erro_validacao", mensagem: "falta x" }, "h").mensagem, "falta x");
  assert.equal(lerResposta(202, { status: "processando_autorizacao" }, "h").status, "processando");
  const ok = lerResposta(200, { status: "autorizado", numero: "12", caminho_xml_nota_fiscal: "/a.xml", url_danfse: "https://s3/x.pdf" }, "https://f");
  assert.deepEqual([ok.status, ok.numero, ok.urlXml, ok.urlPdf], ["autorizada", "12", "https://f/a.xml", "https://s3/x.pdf"]);
  assert.equal(dataHoraDeEmissao(new Date("2027-01-01T00:00:00Z")), "2026-12-31T20:59:00-0300");
});
