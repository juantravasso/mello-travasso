import "server-only";
import { prisma } from "@/lib/prisma";
import { normalizarNomeDeEmpresa, normalizarUsuarioLogin, pareceEmail } from "@/lib/auth/usuarioLogin";

const MAX_CANDIDATOS_LOGIN = 5;

/**
 * Quem pode ser a pessoa que está entrando. Com e-mail no campo de usuário (contas antigas): essa conta. Senão: quem tem
 * esse usuário numa empresa cujo nome (razão social ou fantasia) bate com o digitado, sem diferença de acento, caixa
 * ou pontuação. Nomes de empresa não são únicos, então pode haver mais de um; a senha decide.
 */
export async function acharUsuariosParaEntrar(empresaDigitada: string | undefined, usuarioDigitado: string) {
  if (pareceEmail(usuarioDigitado)) {
    const porEmail = await prisma.usuario.findUnique({ where: { email: usuarioDigitado.trim().toLowerCase() } });
    return porEmail ? [porEmail] : [];
  }
  const login = normalizarUsuarioLogin(usuarioDigitado);
  const empresaAlvo = normalizarNomeDeEmpresa(empresaDigitada ?? "");
  if (!login || !empresaAlvo) return [];
  const doLogin = await prisma.usuario.findMany({
    where: { usuarioLogin: login },
    include: { empresa: { select: { razaoSocial: true, nomeFantasia: true } } },
    take: 500,
  });
  return doLogin
    .filter((u) => normalizarNomeDeEmpresa(u.empresa.razaoSocial) === empresaAlvo || (u.empresa.nomeFantasia && normalizarNomeDeEmpresa(u.empresa.nomeFantasia) === empresaAlvo))
    .slice(0, MAX_CANDIDATOS_LOGIN);
}
