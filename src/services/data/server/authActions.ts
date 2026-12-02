"use server";

import { headers } from "next/headers";
import { after } from "next/server";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { gerarHash, verificarSenha, verificarSenhaFicticia } from "@/lib/auth/senha";
import { criarSessao, apagarSessaoAtual, apagarOutrasSessoes, limparSessoesExpiradas } from "@/lib/auth/sessao";
import { exigirSessaoAction, obterRecursosDaEmpresa } from "@/lib/auth/dal";
import { calcularFimDoTeste } from "@/lib/auth/plano";
import { verificarLimite, extrairIpConfiavel, limparLimitesExpirados } from "@/lib/auth/limite";
import { z } from "zod";
import { emailSchema, entrarSchema, trocarSenhaSchema } from "@/lib/validacao/auth";
import { criarContaSchema } from "@/lib/validacao/cadastro";
import { normalizarDocumento } from "@/lib/documento";
import { normalizarNomeDeEmpresa, normalizarUsuarioLogin, pareceEmail, sugerirUsuarioLogin, TAMANHO_MINIMO_USUARIO } from "@/lib/auth/usuarioLogin";
import { normalizarModulos, primeiraRotaPermitida, TODOS_OS_MODULOS } from "@/lib/auth/modulos";
import { MARCA } from "@/lib/marca";
import { VERSAO_TERMOS_ATUAL } from "@/lib/termos";
import type { ResultadoAction } from "@/types";
import { acharUsuariosParaEntrar } from "./loginCore.server";
import { emitirConfirmacaoDeEmail } from "./emailConfirmacao.server";
import { resolverEmpresaConvidante } from "./conviteCore.server";
import { obterConfigCiclo } from "./cicloDeVidaCore.server";
import { registrarEvento, registrarEventoSeguro } from "./eventosCore.server";

// Não diz qual dos dois já existe (e-mail ou CPF/CNPJ): revelar isso deixaria qualquer pessoa descobrir quem tem conta.
// Diz o que fazer: entrar ou recuperar a senha.
const MENSAGEM_CADASTRO_DUPLICADO = "Já existe uma conta com este e-mail ou com este CPF/CNPJ. Se for a sua, entre na conta ou recupere a senha.";
const LIMITE_CADASTROS_POR_HORA = 5;

const MENSAGEM_LOGIN_INVALIDO = "Empresa, usuário ou senha incorretos.";
const MENSAGEM_BLOQUEADO = "Muitas tentativas. Tente de novo em 15 minutos.";
const MENSAGEM_CONTA_BLOQUEADA = `Esta conta está bloqueada. Fale com o suporte: ${MARCA.emailContato}.`;
const MAX_FALHAS = 5;
const BLOQUEIO_MS = 15 * 60 * 1000;

function isoAgora(): string {
  return new Date().toISOString();
}

async function obterIp(): Promise<string> {
  return extrairIpConfiavel(await headers());
}

export async function entrar(input: unknown): Promise<ResultadoAction<{ redirecionarPara: string; trocaObrigatoria: boolean }>> {
  const parsed = entrarSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, erro: "VALIDACAO", mensagem: "Preencha empresa, usuário e senha.", campos: formatarErrosZod(parsed) };
  }
  const { empresa: empresaDigitada, usuario: usuarioDigitado, senha } = parsed.data;
  const porEmail = pareceEmail(usuarioDigitado);
  const chaveConta = porEmail ? usuarioDigitado.trim().toLowerCase() : `${normalizarNomeDeEmpresa(empresaDigitada ?? "")}:${normalizarUsuarioLogin(usuarioDigitado)}`;
  const ip = await obterIp();

  // Limpeza oportunista (PRD §7, LGPD/Retenção) — não é um job agendado, só
  // uma chance pequena a cada login de não deixar sessões/janelas vencidas
  // se acumularem para sempre. Serverless não tem cron nativo sem custo
  // extra; isto é suficiente para o volume deste app.
  if (Math.random() < 0.01) {
    await Promise.all([limparSessoesExpiradas(), limparLimitesExpirados()]);
  }

  const limitePorConta = await verificarLimite(`login:${chaveConta}:${ip}`, MAX_FALHAS, 60_000);
  const limitePorIp = await verificarLimite(`login:ip:${ip}`, 20, 60_000);
  if (!limitePorConta.permitido || !limitePorIp.permitido) {
    return { ok: false, erro: "LIMITE", mensagem: MENSAGEM_BLOQUEADO };
  }

  const candidatos = await acharUsuariosParaEntrar(empresaDigitada, usuarioDigitado);

  if (candidatos.length === 0) {
    await verificarSenhaFicticia(senha);
    return { ok: false, erro: "VALIDACAO", mensagem: MENSAGEM_LOGIN_INVALIDO };
  }

  // Duas empresas podem ter o mesmo nome: vale quem tem a senha certa. Conta travada não é testada.
  const livres = candidatos.filter((c) => !(c.bloqueadoAte && new Date(c.bloqueadoAte).getTime() > Date.now()));
  if (livres.length === 0) {
    await verificarSenhaFicticia(senha);
    return { ok: false, erro: "LIMITE", mensagem: MENSAGEM_BLOQUEADO };
  }
  let usuario: (typeof livres)[number] | null = null;
  for (const candidato of livres) {
    if (await verificarSenha(senha, candidato.senhaHash)) {
      usuario = candidato;
      break;
    }
  }

  if (!usuario) {
    // RF-10: "5 falhas em 15 min". Sem uma janela, falhas antigas nunca
    // expirariam sozinhas — ultimaFalhaLoginEm (só gravado aqui, nunca em
    // login OK ou troca de senha) marca a última falha: se ela é mais antiga
    // que 15 min, a série reinicia em 1 em vez de continuar somando.
    let bloqueou = false;
    for (const candidato of livres) {
      const ultimaFalhaDentroDaJanela = candidato.ultimaFalhaLoginEm ? Date.now() - new Date(candidato.ultimaFalhaLoginEm).getTime() < BLOQUEIO_MS : false;
      const novasFalhas = ultimaFalhaDentroDaJanela ? candidato.falhasLogin + 1 : 1;
      const bloqueadoAte = novasFalhas >= MAX_FALHAS ? new Date(Date.now() + BLOQUEIO_MS).toISOString() : null;
      if (bloqueadoAte) bloqueou = true;
      const agora = isoAgora();
      await prisma.usuario.update({
        where: { id: candidato.id },
        data: { falhasLogin: bloqueadoAte ? 0 : novasFalhas, bloqueadoAte, ultimaFalhaLoginEm: agora, atualizadoEm: agora },
      });
    }
    return {
      ok: false,
      erro: bloqueou ? "LIMITE" : "VALIDACAO",
      mensagem: bloqueou ? MENSAGEM_BLOQUEADO : MENSAGEM_LOGIN_INVALIDO,
    };
  }

  // Bloqueio da administração (usuário ou empresa). Só depois de a senha conferir: quem erra a
  // senha recebe a resposta de sempre, então a mensagem não serve para descobrir contas.
  const empresa = await prisma.empresa.findUnique({ where: { id: usuario.empresaId }, select: { plano: true, bloqueadaEm: true } });
  if (usuario.bloqueadoPlataformaEm || empresa?.bloqueadaEm) {
    return { ok: false, erro: "VALIDACAO", mensagem: MENSAGEM_CONTA_BLOQUEADA };
  }
  // Usuário desativado ou com a senha temporária vencida: também só depois de a senha conferir.
  if (usuario.desativadoEm) {
    return { ok: false, erro: "VALIDACAO", mensagem: "Esta conta foi desativada. Fale com o responsável pela sua empresa." };
  }
  if (usuario.trocarSenha && usuario.senhaTemporariaExpiraEm && new Date(usuario.senhaTemporariaExpiraEm).getTime() <= Date.now()) {
    return {
      ok: false,
      erro: "VALIDACAO",
      mensagem: "A senha temporária venceu. Peça ao responsável pela sua empresa para redefinir o seu acesso.",
    };
  }

  await prisma.usuario.update({
    where: { id: usuario.id },
    data: { falhasLogin: 0, bloqueadoAte: null, atualizadoEm: isoAgora() },
  });
  // Um login por vez: entrar derruba as sessões que a pessoa tinha em outros aparelhos ou navegadores.
  await prisma.sessao.deleteMany({ where: { usuarioId: usuario.id } });
  await criarSessao(usuario.id);
  // Primeiro acesso de verdade (funcionário que entra pela primeira vez com a senha temporária, por exemplo). A chave única
  // faz os logins seguintes não contarem de novo.
  await registrarEventoSeguro({ tipo: "primeiro_acesso", empresaId: usuario.empresaId, usuarioId: usuario.id, chave: `primeiro-acesso:${usuario.id}` });

  // Empresa só com a rede (plano gratuito) não tem dashboard: entra na rede.
  // O funcionário começa no primeiro módulo que o dono liberou para ele (o dono, no dashboard).
  const recursos = await obterRecursosDaEmpresa(usuario.empresaId);
  const pessoa = { papel: usuario.papel, modulos: usuario.papel === "dono" ? TODOS_OS_MODULOS : normalizarModulos(usuario.modulos) };
  const inicio = empresa?.plano === "gratuito" ? "/rede" : primeiraRotaPermitida(pessoa, recursos);

  return {
    ok: true,
    dados: {
      redirecionarPara: usuario.trocarSenha ? "/configuracoes?trocarSenha=1" : inicio,
      trocaObrigatoria: usuario.trocarSenha,
    },
  };
}

export async function sair(): Promise<ResultadoAction<null>> {
  await apagarSessaoAtual();
  return { ok: true, dados: null };
}

export async function trocarSenha(input: unknown): Promise<ResultadoAction<null>> {
  // É a única ação que passa com a troca de senha pendente.
  const sessao = await exigirSessaoAction({ permitirTrocaPendente: true });

  const parsed = trocarSenhaSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, erro: "VALIDACAO", mensagem: "Confira os campos de senha.", campos: formatarErrosZod(parsed) };
  }
  const { senhaAtual, senhaNova } = parsed.data;
  if (senhaNova === senhaAtual) {
    return { ok: false, erro: "VALIDACAO", mensagem: "A nova senha precisa ser diferente da atual.", campos: { senhaNova: "A nova senha precisa ser diferente da atual." } };
  }

  const usuario = await prisma.usuario.findUnique({ where: { id: sessao.usuarioId } });
  if (!usuario) {
    // Sessão válida mas o usuário não existe mais (registro apagado) — caso
    // raro, mas a mensagem de login não faz sentido neste fluxo autenticado.
    return { ok: false, erro: "NAO_AUTENTICADO", mensagem: "Não foi possível confirmar sua conta. Entre novamente." };
  }

  const senhaAtualOk = await verificarSenha(senhaAtual, usuario.senhaHash);
  if (!senhaAtualOk) {
    return { ok: false, erro: "VALIDACAO", mensagem: "Senha atual incorreta.", campos: { senhaAtual: "Senha atual incorreta." } };
  }

  const novoHash = await gerarHash(senhaNova);
  await prisma.usuario.update({
    where: { id: usuario.id },
    data: { senhaHash: novoHash, trocarSenha: false, senhaTemporariaExpiraEm: null, atualizadoEm: isoAgora() },
  });
  await apagarOutrasSessoes(usuario.id);

  return { ok: true, dados: null };
}

export async function criarConta(
  input: unknown,
): Promise<ResultadoAction<{ redirecionarPara: string; trocaObrigatoria: boolean }>> {
  // RF-21: campo honeypot preenchido → sucesso falso, sem tocar o banco nem
  // revelar ao bot que foi identificado. Checado antes do schema (que não
  // valida o conteúdo desse campo, só a forma) e antes do rate limit (não
  // gasta a cota de um IP legítimo com tentativas de bot).
  if (input && typeof input === "object" && "empresaConfirmacao" in input) {
    const honeypot = (input as Record<string, unknown>).empresaConfirmacao;
    if (typeof honeypot === "string" && honeypot.trim() !== "") {
      return { ok: true, dados: { redirecionarPara: "/dashboard", trocaObrigatoria: false } };
    }
  }

  const parsed = criarContaSchema.safeParse(input);
  if (!parsed.success) {
    // As mensagens de cada campo já vêm do esquema (dizem o que está errado e o que fazer), inclusive a do documento.
    const campos = formatarErrosZod(parsed);
    const quantidade = Object.keys(campos).length;
    return {
      ok: false,
      erro: "VALIDACAO",
      mensagem: quantidade === 1 ? "Há 1 campo para corrigir antes de criar a conta." : `Há ${quantidade} campos para corrigir antes de criar a conta.`,
      campos,
    };
  }
  // O limite vem depois da validação de formato: erro de digitação (CNPJ, CEP, campo vazio) não gasta
  // tentativa. Continua antes de qualquer consulta ao banco, que é o que revelaria se um documento
  // ou e-mail já tem conta.
  const ip = await obterIp();
  const limite = await verificarLimite(`cadastro:ip:${ip}`, LIMITE_CADASTROS_POR_HORA, 60 * 60 * 1000);
  if (!limite.permitido) {
    return { ok: false, erro: "LIMITE", mensagem: "Muitos cadastros a partir deste endereço. Tente de novo mais tarde." };
  }

  const dadosForm = parsed.data;
  const documentoNormalizado = normalizarDocumento(dadosForm.documento);
  if (!documentoNormalizado) {
    return { ok: false, erro: "VALIDACAO", mensagem: "Documento inválido." };
  }

  // Checagem combinada antes de gastar o hash/transação: consultar as duas
  // unicidades em paralelo e responder a mesma mensagem/tempo para as duas
  // evita que alguém meça a diferença de tempo entre "documento existe" e
  // "e-mail existe" (a transação abaixo cria Empresa antes de Usuario, então
  // sem isso as duas falhas teriam latências bem diferentes). A unique
  // constraint do Postgres continua sendo a rede de segurança real contra
  // corrida — isto aqui só cobre o caso comum, sem tempo desigual.
  const [documentoExistente, emailExistente] = await Promise.all([
    prisma.empresa.findUnique({ where: { documento: documentoNormalizado }, select: { id: true } }),
    dadosForm.email ? prisma.usuario.findUnique({ where: { email: dadosForm.email }, select: { id: true } }) : Promise.resolve(null),
  ]);
  if (documentoExistente || emailExistente) {
    return { ok: false, erro: "VALIDACAO", mensagem: MENSAGEM_CADASTRO_DUPLICADO };
  }

  // Link de convite de outra empresa: só rastreio. Código inválido, desconhecido ou de empresa bloqueada é ignorado,
  // e o cadastro segue (o convite nunca impede nem revela nada sobre uma conta nova).
  const convidadaPorId = await resolverEmpresaConvidante(dadosForm.codigoConvite);

  const senhaHash = await gerarHash(dadosForm.senha);
  const agora = isoAgora();
  const soRede = dadosForm.modo === "rede";
  const configCiclo = await obterConfigCiclo();
  const testeTerminaEm = soRede ? null : calcularFimDoTeste(configCiclo.testeDias);

  try {
    const resultado = await prisma.$transaction(async (tx) => {
      const empresa = await tx.empresa.create({
        data: {
          documento: documentoNormalizado,
          razaoSocial: dadosForm.razaoSocial,
          nomeFantasia: dadosForm.nomeFantasia,
          tipoPessoa: dadosForm.tipoPessoa,
          situacaoCadastral: dadosForm.situacaoCadastral,
          telefone: dadosForm.telefone,
          emailContato: dadosForm.email,
          cep: dadosForm.cep,
          logradouro: dadosForm.logradouro,
          numero: dadosForm.numero,
          complemento: dadosForm.complemento,
          bairro: dadosForm.bairro,
          cidade: dadosForm.cidade,
          estado: dadosForm.estado,
          plano: soRede ? "gratuito" : "teste",
          testeTerminaEm,
          aceiteTermosVersao: VERSAO_TERMOS_ATUAL,
          aceiteTermosEm: agora,
          convidadaPorId,
          indicadaPorConvite: Boolean(convidadaPorId && dadosForm.comoIndicacao),
          criadoEm: agora,
          atualizadoEm: agora,
        },
      });
      const usuario = await tx.usuario.create({
        data: {
          empresaId: empresa.id,
          nome: dadosForm.nomeUsuario,
          email: dadosForm.email,
          // O dono entra por empresa + usuário: o primeiro nome dele (único na empresa, que acabou de nascer).
          usuarioLogin: sugerirUsuarioLogin(dadosForm.nomeUsuario) || "dono",
          senhaHash,
          papel: "dono",
          criadoEm: agora,
          atualizadoEm: agora,
        },
      });
      // Métricas do funil: idempotentes (a chave é o próprio fato) e na mesma transação do cadastro.
      const quando = new Date(agora);
      await registrarEvento(tx, { tipo: "cadastro_concluido", empresaId: empresa.id, usuarioId: usuario.id, chave: `cadastro:${empresa.id}`, dados: { modo: dadosForm.modo }, agora: quando });
      await registrarEvento(tx, { tipo: "primeiro_acesso", empresaId: empresa.id, usuarioId: usuario.id, chave: `primeiro-acesso:${usuario.id}`, agora: quando });
      if (!soRede) {
        await registrarEvento(tx, { tipo: "teste_iniciado", empresaId: empresa.id, usuarioId: usuario.id, chave: `teste:${empresa.id}:${testeTerminaEm}`, dados: { dias: configCiclo.testeDias, origem: "cadastro" }, agora: quando });
      }
      return usuario;
    });

    await criarSessao(resultado.id);
    // Confirmação de e-mail depois da resposta: o tempo do envio não pode distinguir "conta criada"
    // de "cadastro duplicado" (que responde sem enviar). Falha de envio não derruba o cadastro: há reenvio no app.
    if (resultado.email) {
      const paraConfirmar = { id: resultado.id, nome: resultado.nome, email: resultado.email };
      after(() =>
        emitirConfirmacaoDeEmail(paraConfirmar).catch((e) => {
          console.error("[auth] falha ao emitir confirmação de e-mail:", e instanceof Error ? e.name : "erro");
        }),
      );
    }
    return {
      ok: true,
      dados: { redirecionarPara: "/minha-rede/perfil", trocaObrigatoria: false },
    };
  } catch (erro) {
    // RF-06: documento ou e-mail já cadastrados (unique constraint) viram a
    // mesma mensagem genérica das duas — nunca dizer qual colidiu.
    if (erro instanceof Prisma.PrismaClientKnownRequestError && erro.code === "P2002") {
      return { ok: false, erro: "VALIDACAO", mensagem: MENSAGEM_CADASTRO_DUPLICADO };
    }
    throw erro;
  }
}

const atualizarContaSchema = z
  .object({
    nome: z.string().trim().min(3, "Informe o nome e o sobrenome").max(160, "Nome muito longo"),
    usuario: z
      .string()
      .trim()
      .transform(normalizarUsuarioLogin)
      .refine((u) => u.length >= TAMANHO_MINIMO_USUARIO, `O usuário precisa ter ao menos ${TAMANHO_MINIMO_USUARIO} letras ou números`),
    // Vazio tira o e-mail da conta.
    email: z.preprocess((v) => (typeof v === "string" && v.trim() === "" ? undefined : v), emailSchema.optional()),
    senhaAtual: z.string().min(1, "Informe a sua senha para confirmar").max(128),
  })
  .strict();

/**
 * A própria pessoa muda nome, usuário de entrada e e-mail (ou tira o e-mail). Pede a senha atual: o usuário e o e-mail são
 * o caminho de entrada e de recuperação da conta. Trocar o e-mail exige confirmar o novo endereço de novo.
 */
export async function atualizarMinhaConta(input: unknown): Promise<ResultadoAction<{ emailParaConfirmar: boolean }>> {
  const sessao = await exigirSessaoAction();
  const parsed = atualizarContaSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, erro: "VALIDACAO", mensagem: parsed.error.issues[0]?.message ?? "Confira os dados.", campos: formatarErrosZod(parsed) };
  }
  const { nome, usuario, email, senhaAtual } = parsed.data;

  const limite = await verificarLimite(`conta-editar:${sessao.usuarioId}`, 10, 60 * 60 * 1000);
  if (!limite.permitido) return { ok: false, erro: "LIMITE", mensagem: "Muitas tentativas. Tente de novo mais tarde." };

  const atual = await prisma.usuario.findUnique({ where: { id: sessao.usuarioId } });
  if (!atual || !(await verificarSenha(senhaAtual, atual.senhaHash))) {
    return { ok: false, erro: "VALIDACAO", mensagem: "Senha incorreta.", campos: { senhaAtual: "Senha incorreta." } };
  }

  if (usuario !== atual.usuarioLogin) {
    const repetido = await prisma.usuario.findFirst({ where: { empresaId: atual.empresaId, usuarioLogin: usuario, NOT: { id: atual.id } }, select: { id: true } });
    if (repetido) {
      const mensagem = `Já existe alguém com o usuário "${usuario}" nesta empresa. Escolha outro.`;
      return { ok: false, erro: "VALIDACAO", mensagem, campos: { usuario: mensagem } };
    }
  }
  const emailMudou = (email ?? null) !== atual.email;
  try {
    await prisma.usuario.update({
      where: { id: atual.id },
      data: { nome, usuarioLogin: usuario, email: email ?? null, ...(emailMudou ? { emailConfirmadoEm: null } : {}), atualizadoEm: isoAgora() },
    });
  } catch (erro) {
    if (erro instanceof Prisma.PrismaClientKnownRequestError && erro.code === "P2002") {
      return { ok: false, erro: "VALIDACAO", mensagem: "Não foi possível usar estes dados. Tente outro usuário ou e-mail.", campos: { email: "Tente outro e-mail." } };
    }
    throw erro;
  }
  if (emailMudou && email) {
    const paraConfirmar = { id: atual.id, nome, email };
    after(() => emitirConfirmacaoDeEmail(paraConfirmar).catch(() => undefined));
  }
  return { ok: true, dados: { emailParaConfirmar: emailMudou && Boolean(email) } };
}

function formatarErrosZod(parsed: { success: false; error: { issues: { path: PropertyKey[]; message: string }[] } }) {
  const campos: Record<string, string> = {};
  for (const issue of parsed.error.issues) {
    const chave = String(issue.path[0] ?? "form");
    if (!campos[chave]) campos[chave] = issue.message;
  }
  return campos;
}
