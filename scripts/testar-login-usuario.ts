import { randomBytes } from "node:crypto";
import assert from "node:assert/strict";
import { PrismaClient } from "@prisma/client";
import { gerarHash, verificarSenha } from "../src/lib/auth/senha";
import * as usuarios from "../src/services/data/server/usuariosEmpresaCore.server";
import { acharUsuariosParaEntrar } from "../src/services/data/server/loginCore.server";

// Login por empresa + usuário: criação pelo dono (senha 1234…, usuário único, e-mail opcional) e a busca de quem entra.
// Banco DEMO, descartável (marcador aleatório); apaga só o que criou. Rodar como os outros testar:* (ver README).
const prisma = new PrismaClient();
const marca = `login-${randomBytes(3).toString("hex")}`;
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

async function main() {
  const empresa = await prisma.empresa.create({
    data: { documento: marca, razaoSocial: `${marca} Construções Ltda.`, nomeFantasia: `Alfa ${marca}`, tipoPessoa: "pj", plano: "ativo", aceiteTermosVersao: "t", aceiteTermosEm: iso(), primeiraPublicacaoEm: iso(), criadoEm: iso(), atualizadoEm: iso() },
  });
  const senhaDoDono = "SenhaDoDono#1";
  const dono = await prisma.usuario.create({
    data: { empresaId: empresa.id, nome: "Maria Silva", usuarioLogin: "maria", email: `${marca}@teste.local`, senhaHash: await gerarHash(senhaDoDono), papel: "dono", criadoEm: iso(), atualizadoEm: iso() },
  });
  const ctx = { usuarioId: dono.id, empresaId: empresa.id };
  // Plano "ativo" já traz módulos de gestão no banco demo; pega um que caiba.
  const modulos = (await usuarios.modulosDaEmpresa(empresa.id)).slice(0, 1);
  assert.ok(modulos.length > 0, "o plano de teste precisa liberar ao menos um módulo");

  let acessoJoao: Awaited<ReturnType<typeof usuarios.criar>>;

  await teste("1. dono cadastra funcionário sem e-mail: usuário pelo primeiro nome, senha 1234 + 6 sorteados, empresa na resposta", async () => {
    acessoJoao = await usuarios.criar(ctx, { nome: "João Pedreira", usuario: "João", modulos }, senhaDoDono);
    assert.equal(acessoJoao.usuario, "joao");
    assert.equal(acessoJoao.email, undefined);
    assert.equal(acessoJoao.empresa, `Alfa ${marca}`);
    assert.match(acessoJoao.senhaTemporaria, /^1234[a-hj-km-np-z2-9]{6}$/);
    const u = await prisma.usuario.findUniqueOrThrow({ where: { id: acessoJoao.usuarioId! } });
    assert.equal(u.email, null);
    assert.equal(u.trocarSenha, true, "só entra no sistema depois de trocar a senha");
    assert.ok(u.senhaTemporariaExpiraEm);
    assert.equal(await verificarSenha(acessoJoao.senhaTemporaria, u.senhaHash), true);
  });

  await teste("2. senha inicial é diferente para cada pessoa", async () => {
    const outro = await usuarios.criar(ctx, { nome: "Pedro Alves", usuario: "pedro", modulos }, senhaDoDono);
    assert.notEqual(outro.senhaTemporaria, acessoJoao.senhaTemporaria);
  });

  await teste("3. mesmo usuário na mesma empresa é recusado (inclusive com acento e o do dono); com inicial do sobrenome passa", async () => {
    await assert.rejects(() => usuarios.criar(ctx, { nome: "João Souza", usuario: "joão", modulos }, senhaDoDono), /Já existe alguém com o usuário "joao"/);
    await assert.rejects(() => usuarios.criar(ctx, { nome: "Maria Costa", usuario: "Maria", modulos }, senhaDoDono), /Já existe alguém com o usuário "maria"/);
    const ok = await usuarios.criar(ctx, { nome: "João Souza", usuario: "joaos", modulos }, senhaDoDono);
    assert.equal(ok.usuario, "joaos");
  });

  await teste("4. e-mail é opcional, mas se vier precisa ser válido", async () => {
    await assert.rejects(() => usuarios.criar(ctx, { nome: "Ana Lima", usuario: "ana", email: "isso-nao-e-email", modulos }, senhaDoDono));
    const ok = await usuarios.criar(ctx, { nome: "Ana Lima", usuario: "ana", email: `${marca}-ana@teste.local`, modulos }, senhaDoDono);
    assert.equal(ok.email, `${marca}-ana@teste.local`);
  });

  await teste("5. quem entra é achado por empresa + usuário, sem diferença de acento, caixa ou pontuação; empresa errada não acha", async () => {
    const porFantasia = await acharUsuariosParaEntrar(`  ALFA  ${marca.toUpperCase()} `, "João");
    assert.deepEqual(porFantasia.map((u) => u.usuarioLogin), ["joao"]);
    const porRazao = await acharUsuariosParaEntrar(`${marca} construcoes ltda`, "joao");
    assert.equal(porRazao.length, 1);
    assert.deepEqual(await acharUsuariosParaEntrar("Outra empresa", "joao"), []);
    assert.deepEqual(await acharUsuariosParaEntrar(`Alfa ${marca}`, "naoexiste"), []);
    assert.deepEqual(await acharUsuariosParaEntrar(undefined, "joao"), []);
  });

  await teste("6. e-mail no campo de usuário ainda entra (contas antigas), sem empresa", async () => {
    const r = await acharUsuariosParaEntrar(undefined, `${marca}@TESTE.local`);
    assert.deepEqual(r.map((u) => u.id), [dono.id]);
  });

  await teste("7. a lista mostra o usuário de cada um e não vaza a senha", async () => {
    const lista = await usuarios.listar({ ...ctx });
    const joao = lista.usuarios.find((u) => u.usuario === "joao");
    assert.ok(joao);
    assert.equal(joao.email, undefined);
    assert.equal(joao.situacao, "aguardando_primeiro_acesso");
    assert.ok(!JSON.stringify(lista).includes(acessoJoao.senhaTemporaria));
  });

  await teste("8. redefinir: nova senha 1234…, volta a exigir troca e derruba as sessões", async () => {
    await prisma.sessao.create({ data: { id: `${marca}-s1`, usuarioId: acessoJoao.usuarioId!, expiraEm: new Date(Date.now() + 1e6).toISOString(), criadoEm: iso(), ultimoUsoEm: iso() } });
    await prisma.usuario.update({ where: { id: acessoJoao.usuarioId! }, data: { trocarSenha: false } });
    const novo = await usuarios.redefinirAcesso(ctx, acessoJoao.usuarioId!, senhaDoDono);
    assert.match(novo.senhaTemporaria, /^1234/);
    assert.notEqual(novo.senhaTemporaria, acessoJoao.senhaTemporaria);
    assert.equal(novo.usuario, "joao");
    const u = await prisma.usuario.findUniqueOrThrow({ where: { id: acessoJoao.usuarioId! } });
    assert.equal(u.trocarSenha, true);
    assert.equal(await verificarSenha(novo.senhaTemporaria, u.senhaHash), true);
    assert.equal(await prisma.sessao.count({ where: { usuarioId: u.id } }), 0);
  });

  await teste("9. o banco impede dois usuários iguais na mesma empresa, mas aceita o mesmo usuário em empresas diferentes", async () => {
    await assert.rejects(() => prisma.usuario.create({ data: { empresaId: empresa.id, nome: "X", usuarioLogin: "joao", senhaHash: "x", criadoEm: iso(), atualizadoEm: iso() } }));
    const outra = await prisma.empresa.create({
      data: { documento: `${marca}-2`, razaoSocial: `${marca} Outra`, tipoPessoa: "pj", plano: "ativo", aceiteTermosVersao: "t", aceiteTermosEm: iso(), primeiraPublicacaoEm: iso(), criadoEm: iso(), atualizadoEm: iso() },
    });
    await prisma.usuario.create({ data: { empresaId: outra.id, nome: "João", usuarioLogin: "joao", senhaHash: "x", criadoEm: iso(), atualizadoEm: iso() } });
    // Mesmo usuário, empresas com nomes diferentes: cada empresa acha o seu.
    assert.equal((await acharUsuariosParaEntrar(`${marca} Outra`, "joao")).length, 1);
  });
}

async function limpar() {
  const empresas = await prisma.empresa.findMany({ where: { razaoSocial: { startsWith: marca } }, select: { id: true } });
  const ids = empresas.map((e) => e.id);
  const usuarioIds = (await prisma.usuario.findMany({ where: { empresaId: { in: ids } }, select: { id: true } })).map((u) => u.id);
  await prisma.$transaction([
    prisma.sessao.deleteMany({ where: { usuarioId: { in: usuarioIds } } }),
    prisma.usuario.deleteMany({ where: { empresaId: { in: ids } } }),
    prisma.empresa.deleteMany({ where: { id: { in: ids } } }),
  ]);
  const hash = await import("node:crypto").then((c) => (k: string) => c.createHash("sha256").update(k).digest("hex"));
  for (const id of ids) await prisma.$executeRaw`DELETE FROM "LimiteTaxa" WHERE "chave" = ${hash(`usuarios-criar:${id}`)}`;
}

main()
  .catch((e) => resultados.push({ nome: "execução", ok: false, erro: e instanceof Error ? (e.stack ?? e.message) : String(e) }))
  .finally(async () => {
    await limpar().catch((err) => console.error("FALHA NA LIMPEZA — conferir registros com o marcador", marca, err));
    const sobraram = await prisma.empresa.count({ where: { razaoSocial: { startsWith: marca } } }).catch(() => -1);
    await prisma.$disconnect();
    for (const r of resultados) console.log(`${r.ok ? "ok    " : "FALHOU"} ${r.nome}${r.erro ? `\n         ${r.erro}` : ""}`);
    const falhas = resultados.filter((r) => !r.ok).length;
    console.log(`\n${resultados.length - falhas}/${resultados.length} cenários passaram. Empresas que sobraram: ${sobraram}.`);
    process.exit(falhas === 0 && sobraram === 0 ? 0 : 1);
  });
