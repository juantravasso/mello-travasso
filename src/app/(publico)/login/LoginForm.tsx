"use client";

import { useActionState, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { entrar } from "@/services/data/server/authActions";
import { Input } from "@/components/ui/Input";
import { Button } from "@/components/ui/Button";

interface EstadoLogin {
  erroGeral?: string;
  campos?: Record<string, string>;
}

const ESTADO_INICIAL: EstadoLogin = {};
const CHAVE_EMPRESA = "elo:ultima-empresa";

// Só o nome da empresa fica guardado neste navegador (nunca usuário nem senha), para não digitar toda vez.
function lerEmpresaSalva(): string {
  try {
    return localStorage.getItem(CHAVE_EMPRESA) ?? "";
  } catch {
    return "";
  }
}
function guardarEmpresa(nome: string): void {
  try {
    if (nome.trim()) localStorage.setItem(CHAVE_EMPRESA, nome.trim());
  } catch {
    // navegador sem armazenamento (janela privada): só não lembra
  }
}

export function LoginForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [empresa, setEmpresa] = useState("");
  const [usuario, setUsuario] = useState("");
  // Com e-mail no campo de usuário a empresa não é necessária.
  const entraPorEmail = usuario.includes("@");

  useEffect(() => {
    setEmpresa(lerEmpresaSalva());
  }, []);

  async function acao(_estadoAnterior: EstadoLogin, formData: FormData): Promise<EstadoLogin> {
    const resultado = await entrar({
      empresa: String(formData.get("empresa") ?? ""),
      usuario: String(formData.get("usuario") ?? ""),
      senha: String(formData.get("senha") ?? ""),
    });

    if (resultado.ok) {
      if (!String(formData.get("usuario") ?? "").includes("@")) guardarEmpresa(String(formData.get("empresa") ?? ""));
      // Troca de senha obrigatória sempre vence o `next`: sem isso, quem
      // controla a URL de retorno (ex.: um link salvo) pula a tela de troca
      // da senha temporária, que RF-17 exige no primeiro login.
      const next = searchParams.get("next");
      const destino =
        !resultado.dados.trocaObrigatoria && next && /^\/(?![\/\\])/.test(next) ? next : resultado.dados.redirecionarPara;
      router.push(destino);
      router.refresh();
      return ESTADO_INICIAL;
    }

    return { erroGeral: resultado.mensagem, campos: resultado.campos };
  }

  const [estado, formAction, emAndamento] = useActionState(acao, ESTADO_INICIAL);

  return (
    <form action={formAction} className="flex flex-col gap-5" noValidate>
      <Input
        id="empresa"
        name="empresa"
        label="Empresa"
        autoComplete="organization"
        placeholder={entraPorEmail ? "Não precisa quando você entra com e-mail" : "Nome da sua empresa"}
        autoCapitalize="none"
        value={entraPorEmail ? "" : empresa}
        onChange={(e) => setEmpresa(e.target.value)}
        disabled={entraPorEmail}
        required={!entraPorEmail}
        erro={estado.campos?.empresa}
      />
      <Input
        id="usuario"
        name="usuario"
        label="Usuário ou e-mail"
        autoComplete="username"
        placeholder="Seu primeiro nome, ou o seu e-mail"
        autoCapitalize="none"
        spellCheck={false}
        value={usuario}
        onChange={(e) => setUsuario(e.target.value)}
        required
        erro={estado.campos?.usuario}
      />

      <div className="flex flex-col gap-1">
        <Input id="senha" name="senha" type="password" label="Senha" autoComplete="current-password" required erro={estado.campos?.senha} />
        <Link href="/esqueci-senha" className="w-fit py-1 text-xs font-medium text-muted underline underline-offset-4 hover:text-foreground">
          Esqueci minha senha
        </Link>
        <p className="text-xs text-muted">Sem e-mail cadastrado? Peça ao responsável pela sua empresa para redefinir o seu acesso.</p>
      </div>

      {estado.erroGeral && (
        <p role="alert" aria-live="polite" className="rounded-lg border border-danger bg-danger-bg px-3 py-2 text-sm text-danger">
          {estado.erroGeral}
        </p>
      )}

      <Button type="submit" variante="primary" className="w-full shadow-none" aria-busy={emAndamento} disabled={emAndamento}>
        {emAndamento ? "Entrando…" : "Entrar"}
      </Button>
    </form>
  );
}
