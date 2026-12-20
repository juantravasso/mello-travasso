import { randomBytes } from "node:crypto";
import { createServer } from "node:http";
import assert from "node:assert/strict";
import { PrismaClient } from "@prisma/client";
import { lerNfe } from "../src/lib/nfe/lerNfe";
import { darCiencia, listarRecebidas, xmlDaRecebida } from "../src/services/data/server/notasRecebidasCore.server";

// Busca na SEFAZ contra uma Focus SIMULADA. Banco DEMO; apaga só o que criou.
const prisma = new PrismaClient();
const marca = `sz-${randomBytes(3).toString("hex")}`;
const iso = () => new Date().toISOString();
const resultados: { nome: string; ok: boolean; erro?: string }[] = [];
async function teste(nome: string, corpo: () => Promise<void>) {
  try {
    await corpo();
    resultados.push({ nome, ok: true });
  } catch (e) {
    resultados.push({ nome, ok: false, erro: e instanceof Error ? (e.stack ?? e.message) : String(e) });
  }
}

const nota = (i: number) => ({ chave_nfe: `${"3".repeat(40)}${String(i).padStart(4, "0")}`, nome_emitente: `Forn ${i}`, documento_emitente: "11222333000181", valor_total: "100.50", data_emissao: "2026-12-01T10:00:00-03:00", situacao: "autorizada", manifestacao_destinatario: i === 1 ? "ciencia" : null });
const XML = `<?xml version="1.0"?><nfeProc><NFe><infNFe Id="NFe${"3".repeat(43)}1"><ide><nNF>9</nNF><serie>1</serie><dhEmi>2026-12-01T10:00:00-03:00</dhEmi></ide><emit><CNPJ>11222333000181</CNPJ><xNome>Forn</xNome></emit><det nItem="1"><prod><cProd>A</cProd><xProd>Cimento</xProd><uCom>sc</uCom><qCom>2</qCom><vUnCom>50.25</vUnCom><vProd>100.50</vProd></prod></det><total><ICMSTot><vProd>100.50</vProd><vNF>100.50</vNF></ICMSTot></total></infNFe></NFe></nfeProc>`;
const pedidos: string[] = [];
let manifesto: [number, object] = [200, { status: "evento_registrado", status_sefaz: "135" }];
const focus = createServer((req, res) => {
  pedidos.push(`${req.method} ${req.url}`);
  const url = req.url!;
  if (url.startsWith("/v2/nfes_recebidas?")) {
    const versao = Number(new URL(url, "http://x").searchParams.get("versao"));
    const lote = versao === 0 ? Array.from({ length: 100 }, (_, i) => nota(i + 1)) : [nota(101)];
    res.writeHead(200, { "Content-Type": "application/json", "X-Max-Version": versao === 0 ? "100" : "101" });
    return res.end(JSON.stringify(lote));
  }
  if (req.method === "POST") {
    res.writeHead(manifesto[0], { "Content-Type": "application/json" });
    return res.end(JSON.stringify(manifesto[1]));
  }
  if (url.endsWith(`${nota(1).chave_nfe}.xml`)) {
    res.writeHead(200, { "Content-Type": "application/xml" });
    return res.end(XML);
  }
  if (url.endsWith(`${nota(2).chave_nfe}.xml`)) {
    res.writeHead(200, { "Content-Type": "application/xml" });
    return res.end("<resNFe/>");
  }
  res.writeHead(404, { "Content-Type": "application/json" });
  res.end(JSON.stringify({ codigo: "nao_encontrada" }));
});

async function main() {
  await new Promise<void>((r) => focus.listen(0, r));
  const porta = (focus.address() as { port: number }).port;
  const cnpj = `8${Date.now()}`.slice(0, 14);
  const base = { razaoSocial: marca, tipoPessoa: "pj" as const, plano: "ativo" as const, aceiteTermosVersao: "t", aceiteTermosEm: iso(), criadoEm: iso(), atualizadoEm: iso() };
  const e = await prisma.empresa.create({ data: { ...base, documento: cnpj } });
  const outra = await prisma.empresa.create({ data: { ...base, documento: `${marca}-2` } });
  Object.assign(process.env, { FOCUS_NFE_TOKEN: "simulado", FOCUS_NFE_CNPJ: cnpj, FOCUS_NFE_URL: `http://127.0.0.1:${porta}`, FOCUS_NFE_AMBIENTE: "homologacao" });

  await teste("1. lista pagina pela versão e não repete nota", async () => {
    const r = await listarRecebidas(e.id);
    assert.deepEqual([r.ativa, r.teste, r.incompleta, r.notas.length], [true, true, false, 101]);
    assert.deepEqual(pedidos, [`GET /v2/nfes_recebidas?cnpj=${cnpj}&versao=0`, `GET /v2/nfes_recebidas?cnpj=${cnpj}&versao=100`]);
    const primeira = r.notas.find((n) => n.chave === nota(1).chave_nfe)!;
    assert.deepEqual([primeira.valor, primeira.semCiencia, primeira.data], [100.5, false, "2026-12-01"]);
  });

  await teste("2. XML completo é lido como na importação; resumo e chave errada são recusados", async () => {
    const dados = lerNfe(await xmlDaRecebida(e.id, nota(1).chave_nfe));
    assert.equal(dados.itens[0].descricao, "Cimento");
    await assert.rejects(xmlDaRecebida(e.id, nota(2).chave_nfe), /ciência/);
    await assert.rejects(xmlDaRecebida(e.id, "9".repeat(44)), /não chegou/);
    await assert.rejects(xmlDaRecebida(e.id, "123/../x"), /44/);
  });

  await teste("3. ciência repetida (573) não é erro; recusa da SEFAZ é", async () => {
    await darCiencia(e.id, nota(2).chave_nfe);
    manifesto = [200, { status: "erro", status_sefaz: "573" }];
    await darCiencia(e.id, nota(2).chave_nfe);
    manifesto = [200, { status: "erro", status_sefaz: "596", mensagem_sefaz: "fora do prazo" }];
    await assert.rejects(darCiencia(e.id, nota(2).chave_nfe), /fora do prazo/);
  });

  await teste("4. outra empresa não usa a configuração nem chama a Focus", async () => {
    const antes = pedidos.length;
    assert.equal((await listarRecebidas(outra.id)).ativa, false);
    await assert.rejects(xmlDaRecebida(outra.id, nota(1).chave_nfe), /não foi ativada/);
    await assert.rejects(darCiencia(outra.id, nota(1).chave_nfe), /não foi ativada/);
    assert.equal(pedidos.length, antes);
  });
}

main()
  .catch((e) => resultados.push({ nome: "preparação", ok: false, erro: e instanceof Error ? (e.stack ?? e.message) : String(e) }))
  .finally(async () => {
    focus.close();
    await prisma.empresa.deleteMany({ where: { razaoSocial: marca } }).catch((e) => {
      console.error("limpeza falhou:", e);
      resultados.push({ nome: "limpeza", ok: false });
    });
    await prisma.$disconnect();
    for (const r of resultados) console.log(`${r.ok ? "ok  " : "FALHA"} ${r.nome}${r.erro ? `\n${r.erro}` : ""}`);
    console.log(`\n${resultados.filter((r) => r.ok).length}/${resultados.length} passaram`);
    process.exit(resultados.every((r) => r.ok) ? 0 : 1);
  });
