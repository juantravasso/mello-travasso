import { z } from "zod";

/** Tamanho mínimo da senha. A tela, a validação do servidor e os textos de ajuda usam este mesmo número. */
export const TAMANHO_MINIMO_SENHA = 8;
export const TAMANHO_MAXIMO_SENHA = 128;

export const emailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(1, "Informe o e-mail")
  .max(180, "E-mail muito longo")
  .email("Esse e-mail não parece válido. Confira se tem o @ e o final, como nome@empresa.com.br");

export const senhaSchema = z
  .string()
  .min(TAMANHO_MINIMO_SENHA, `A senha precisa ter pelo menos ${TAMANHO_MINIMO_SENHA} caracteres`)
  .max(TAMANHO_MAXIMO_SENHA, `A senha pode ter no máximo ${TAMANHO_MAXIMO_SENHA} caracteres`);

/**
 * Entrada por empresa + usuário + senha. No campo de usuário também vale o e-mail (contas antigas): nesse caso a empresa
 * não é necessária.
 */
export const entrarSchema = z
  .object({
    empresa: z.string().trim().max(200).optional(),
    usuario: z.string().trim().min(1, "Informe o usuário").max(180),
    senha: z.string().min(1, "Informe a senha").max(128),
  })
  .strict()
  .refine((d) => d.usuario.includes("@") || (d.empresa ?? "") !== "", { message: "Informe o nome da empresa", path: ["empresa"] });

export const trocarSenhaSchema = z
  .object({
    senhaAtual: z.string().min(1, "Informe a senha atual").max(128),
    senhaNova: senhaSchema,
  })
  .strict();
