"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { atualizarMinhaConta } from "@/services/data/server/authActions";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";

interface MinhaContaProps {
  nome: string;
  usuario: string;
  email: string;
  empresa: string;
}

/** A própria pessoa muda nome, usuário de entrada e e-mail (que é opcional). Pede a senha atual para confirmar. */
export function MinhaConta({ nome: nomeInicial, usuario: usuarioInicial, email: emailInicial, empresa }: MinhaContaProps) {
  const router = useRouter();
  const [nome, setNome] = useState(nomeInicial);
  const [usuario, setUsuario] = useState(usuarioInicial);
  const [email, setEmail] = useState(emailInicial);
  const [senhaAtual, setSenhaAtual] = useState("");
  const [campos, setCampos] = useState<Record<string, string>>({});
  const [erro, setErro] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [salvando, setSalvando] = useState(false);

  const mudou = nome.trim() !== nomeInicial || usuario.trim() !== usuarioInicial || email.trim() !== emailInicial;

  async function salvar() {
    setSalvando(true);
    setErro(null);
    setAviso(null);
    setCampos({});
    try {
      const r = await atualizarMinhaConta({ nome, usuario, email, senhaAtual });
      if (!r.ok) {
        setErro(r.mensagem);
        setCampos(r.campos ?? {});
        return;
      }
      setSenhaAtual("");
      setAviso(r.dados.emailParaConfirmar ? "Dados salvos. Enviamos um e-mail para você confirmar o novo endereço." : "Dados salvos.");
      router.refresh();
    } catch {
      setErro("Não foi possível salvar agora. Tente de novo.");
    } finally {
      setSalvando(false);
    }
  }

  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm text-muted">
        Você entra com o nome da empresa (<strong className="text-foreground">{empresa}</strong>), o seu usuário e a senha.
      </p>
      <Input label="Nome" value={nome} onChange={(e) => setNome(e.target.value)} maxLength={160} erro={campos.nome} />
      <Input label="Usuário de entrada" value={usuario} onChange={(e) => setUsuario(e.target.value)} autoCapitalize="none" spellCheck={false} maxLength={30} erro={campos.usuario} />
      <div className="flex flex-col gap-1">
        <Input label="E-mail (opcional)" type="email" value={email} onChange={(e) => setEmail(e.target.value)} maxLength={180} erro={campos.email} />
        <p className="text-xs text-muted">Com e-mail você recupera a senha sozinho e recebe os avisos da conta. Deixe vazio para não usar.</p>
      </div>
      {mudou && <Input label="Sua senha (para confirmar)" type="password" value={senhaAtual} onChange={(e) => setSenhaAtual(e.target.value)} autoComplete="current-password" erro={campos.senhaAtual} />}
      {erro && !Object.keys(campos).length && (
        <p role="alert" className="text-sm text-danger">
          {erro}
        </p>
      )}
      {aviso && (
        <p role="status" className="text-sm text-success">
          {aviso}
        </p>
      )}
      <Button onClick={salvar} disabled={!mudou || salvando || senhaAtual === ""}>
        {salvando ? "Salvando…" : "Salvar meus dados"}
      </Button>
    </div>
  );
}
