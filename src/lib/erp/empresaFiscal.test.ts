import test from "node:test";
import assert from "node:assert/strict";
import { faltaParaNota } from "./empresaFiscal";
import { atualizarEmpresaSchema } from "@/lib/validacao/empresa";

test("lista só o que falta para emitir nota", () => {
  const completa = { razaoSocial: "X", inscricaoMunicipal: "1", regimeTributario: "1", cep: "20000-000", logradouro: "Rua A", numero: "1", bairro: "Centro", cidade: "Rio de Janeiro", estado: "RJ" };
  assert.deepEqual(faltaParaNota(completa), []);
  assert.deepEqual(faltaParaNota({ ...completa, inscricaoMunicipal: " ", numero: "" }), ["inscrição municipal", "número"]);
});

test("regime e CNAE são conferidos; campo vazio é aceito", () => {
  const base = { razaoSocial: "X" };
  assert.ok(atualizarEmpresaSchema.safeParse({ ...base, regimeTributario: "", cnae: "" }).success);
  assert.ok(atualizarEmpresaSchema.safeParse({ ...base, regimeTributario: "4", cnae: "4321500" }).success);
  assert.ok(!atualizarEmpresaSchema.safeParse({ ...base, regimeTributario: "9" }).success);
  assert.ok(!atualizarEmpresaSchema.safeParse({ ...base, cnae: "43215" }).success);
});
