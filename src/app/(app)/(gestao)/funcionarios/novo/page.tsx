"use client";

import { emAba, useConcluirTela } from "@/components/layout/AbasContext";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import type { AcessoTemporario, CargoItem } from "@/types";
import { rotuloDoModulo, type ModuloChave } from "@/lib/auth/modulos";
import { listarCargos } from "@/services/data/server/cargosActions";
import { criarFuncionarioComAcesso } from "@/services/data/server/funcionariosActions";
import { useFuncionarios } from "@/hooks/useFuncionarios";
import { useObras } from "@/hooks/useObras";
import { mensagemDeErro } from "@/lib/mensagemErroAcao";
import { useAcesso } from "@/components/layout/AcessoContext";
import { SeletorModulos } from "@/components/layout/SeletorModulos";
import { useStatusPlano } from "@/components/layout/StatusPlanoContext";
import { SeletorCargo } from "@/components/funcionarios/SeletorCargo";
import { SelectProjeto } from "@/components/contas/SelectProjeto";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Input } from "@/components/ui/Input";
import { EnviarAcessoWhatsapp } from "@/components/layout/EnviarAcessoWhatsapp";
import { PageHeader } from "@/components/layout/PageHeader";
import { hojeISO } from "@/lib/formatadores";
import { normalizarUsuarioLogin, sugerirUsuarioLogin } from "@/lib/auth/usuarioLogin";

const VALIDADE_DIAS = 7;

function NovoFuncionarioPage() {
  const router = useRouter();
  const concluirTela = useConcluirTela();
  const { obras, criarObra, atualizarObra } = useObras();
  const { criarFuncionario } = useFuncionarios();
  const { somenteLeitura } = useStatusPlano();
  const { pessoa } = useAcesso();
  const souDono = pessoa.papel === "dono";

  const [nome, setNome] = useState("");
  const [cargo, setCargo] = useState("");
  const [cargoEscolhido, setCargoEscolhido] = useState<CargoItem | null>(null);
  const [telefone, setTelefone] = useState("");
  const [email, setEmail] = useState("");
  // Usuário de entrada: sugerido pelo primeiro nome, editável (dois "João" na mesma empresa precisam de usuários diferentes).
  const [usuario, setUsuario] = useState("");
  const [usuarioEditado, setUsuarioEditado] = useState(false);
  const [cpf, setCpf] = useState("");
  const [dataAdmissao, setDataAdmissao] = useState(hojeISO());
  const [obraId, setObraId] = useState("");
  const [salario, setSalario] = useState("");
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  const [comAcesso, setComAcesso] = useState(false);
  const [modulos, setModulos] = useState<ModuloChave[]>([]);
  const [disponiveis, setDisponiveis] = useState<ModuloChave[]>([]);
  const [senhaDoDono, setSenhaDoDono] = useState("");
  const [criado, setCriado] = useState<{ funcionarioId: string; acesso: AcessoTemporario; telefone?: string } | null>(null);

  useEffect(() => {
    if (!souDono) return;
    listarCargos().then((r) => {
      if (r.ok) setDisponiveis(r.dados.modulosDisponiveis);
    });
  }, [souDono]);

  function aoEscolherCargo(nomeCargo: string, c: CargoItem | null) {
    setCargo(nomeCargo);
    setCargoEscolhido(c);
    // O cargo traz os módulos de partida; a pessoa pode ajustar logo abaixo.
    if (c) setModulos(c.modulos);
  }

  const valido = nome.trim() !== "";
  const usuarioFinal = normalizarUsuarioLogin(usuarioEditado ? usuario : sugerirUsuarioLogin(nome));
  // Com cargo escolhido, vale o que o cargo libera (os módulos já vêm marcados e podem ser ajustados); sem cargo, marque ao menos um.
  const temPermissao = modulos.length > 0 || (cargoEscolhido?.modulos.length ?? 0) > 0;
  const acessoValido = !comAcesso || (usuarioFinal.length >= 2 && temPermissao && senhaDoDono !== "");

  async function salvar() {
    if (!valido || !acessoValido) return;
    setSalvando(true);
    setErro(null);
    const dados = {
      nome: nome.trim(),
      cargo: cargo.trim(),
      telefone: telefone.trim() || undefined,
      email: email.trim() || undefined,
      cpf: cpf.trim() || undefined,
      dataAdmissao,
      obraId: obraId || undefined,
      salario: salario ? Number(salario.replace(",", ".")) : undefined,
    };
    try {
      if (comAcesso) {
        const r = await criarFuncionarioComAcesso(dados, { modulos, senhaDoDono, usuario: usuarioFinal });
        if (!r.ok) {
          setErro(r.mensagem);
          return;
        }
        setSenhaDoDono("");
        setCriado({ funcionarioId: r.dados.funcionario.id, acesso: r.dados.acesso, telefone: telefone.trim() || undefined });
        return;
      }
      const funcionario = await criarFuncionario(dados);
      concluirTela();
      router.push(`/funcionarios/${funcionario.id}`);
    } catch (e) {
      setErro(mensagemDeErro(e));
    } finally {
      setSalvando(false);
      setSenhaDoDono("");
    }
  }

  if (criado) {
    const { acesso } = criado;
    return (
      <div className="mx-auto max-w-xl animar-entrada">
        <PageHeader titulo="Funcionário cadastrado" />
        <Card className="flex flex-col gap-3">
          <p className="font-medium text-success">Passe estes dados para {acesso.nome} entrar no sistema</p>
          <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm text-foreground">
            <dt className="text-muted">Empresa</dt>
            <dd className="break-words font-medium">{acesso.empresa}</dd>
            <dt className="text-muted">Usuário</dt>
            <dd className="font-mono font-medium">{acesso.usuario}</dd>
            <dt className="text-muted">Senha inicial</dt>
            <dd className="font-mono font-medium">{acesso.senhaTemporaria}</dd>
            <dt className="text-muted">Acesso a</dt>
            <dd>{acesso.modulos.map(rotuloDoModulo).join(", ")}</dd>
          </dl>
          <p className="text-sm text-muted">
            A pessoa só entra no sistema depois de escolher uma senha só dela. A senha inicial vale por {acesso.validadeDias} dias; depois disso é preciso
            redefinir o acesso em Configurações.
          </p>
          <EnviarAcessoWhatsapp acesso={acesso} telefone={criado.telefone} />
          <Button variante="outline" onClick={() => {
            concluirTela();
            router.push(`/funcionarios/${criado.funcionarioId}`);
          }}>Ir para a ficha do funcionário</Button>
        </Card>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-xl animar-entrada">
      <PageHeader titulo="Novo funcionário" />
      {somenteLeitura && (
        <Card className="mb-3 border-warning bg-warning-bg text-sm text-warning">
          Somente leitura: seu teste ou assinatura não está ativo. Os dados continuam disponíveis para consulta.
        </Card>
      )}
      <Card className="flex flex-col gap-3">
        <Input label="Nome completo" value={nome} onChange={(e) => setNome(e.target.value)} />
        <SeletorCargo value={cargo} onChange={aoEscolherCargo} />
        <div className="grid grid-cols-2 gap-3">
          <Input label="Telefone" value={telefone} onChange={(e) => setTelefone(e.target.value)} />
          <Input label="CPF" value={cpf} onChange={(e) => setCpf(e.target.value)} />
        </div>
        <Input label="E-mail (opcional)" type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
        <div className="grid grid-cols-2 gap-3">
          <Input label="Data de admissão" type="date" value={dataAdmissao} onChange={(e) => setDataAdmissao(e.target.value)} />
          <Input label="Salário (R$, opcional)" inputMode="decimal" value={salario} onChange={(e) => setSalario(e.target.value)} />
        </div>
        <SelectProjeto
          label="Projeto alocado (opcional)"
          value={obraId}
          onChange={setObraId}
          opcoes={obras}
          criarObra={criarObra}
          atualizarObra={atualizarObra}
          vazioEscolhivel
          rotuloVazio="Nenhuma"
        />

        {souDono && (
          <div className="flex flex-col gap-3 border-t border-border pt-3">
            <label className="flex min-h-11 cursor-pointer items-start gap-3 text-sm text-foreground">
              <input type="checkbox" checked={comAcesso} onChange={(e) => setComAcesso(e.target.checked)} className="mt-0.5 h-4 w-4 accent-[var(--color-primary)]" />
              <span>
                <span className="block font-medium">Dar acesso ao sistema a este funcionário</span>
                <span className="block text-xs text-muted">Ele entra com o nome da empresa, o usuário e a senha, e só vê os módulos que você marcar.</span>
              </span>
            </label>
            {comAcesso && (
              <>
                <div role="note" className="rounded-lg border border-warning/40 bg-warning-bg px-3 py-2 text-sm text-warning">
                  A senha inicial começa com <strong className="font-mono">1234</strong> e aparece só depois de salvar. A pessoa <strong>só entra no sistema depois de
                  trocá-la</strong>, e a inicial vale por {VALIDADE_DIAS} dias. Avise o funcionário para entrar logo.
                </div>
                <div>
                  <Input
                    label="Usuário de entrada"
                    value={usuarioEditado ? usuario : sugerirUsuarioLogin(nome)}
                    onChange={(e) => {
                      setUsuarioEditado(true);
                      setUsuario(e.target.value);
                    }}
                    autoCapitalize="none"
                    spellCheck={false}
                    maxLength={30}
                  />
                  <p className="mt-1 text-xs text-muted">O primeiro nome, sem acento. Se já houver alguém com o mesmo usuário na empresa, escolha outro (ex.: joaos).</p>
                </div>
                <p className="text-xs text-muted">
                  {cargoEscolhido && cargoEscolhido.modulos.length > 0
                    ? `Vale o que o cargo "${cargoEscolhido.nome}" libera. Marque ou desmarque abaixo só se esta pessoa for diferente.`
                    : "Sem cargo com permissões, marque ao menos um módulo."}
                </p>
                <SeletorModulos disponiveis={disponiveis} selecionados={modulos} aoMudar={setModulos} desabilitado={salvando} />
                <Input
                  label="Sua senha (para confirmar)"
                  type="password"
                  value={senhaDoDono}
                  onChange={(e) => setSenhaDoDono(e.target.value)}
                  autoComplete="current-password"
                  maxLength={200}
                />
              </>
            )}
          </div>
        )}

        {erro && (
          <p role="alert" className="rounded-lg border border-danger bg-danger-bg px-3 py-2 text-sm text-danger">
            {erro}
          </p>
        )}
        <div className="flex gap-3 pt-2">
          <Button variante="outline" className="flex-1" onClick={() => {
            concluirTela();
            router.back();
          }}>
            Cancelar
          </Button>
          <Button className="flex-1" onClick={salvar} disabled={!valido || !acessoValido || salvando || somenteLeitura}>
            {salvando ? "Salvando…" : comAcesso ? "Salvar e criar acesso" : "Salvar funcionário"}
          </Button>
        </div>
      </Card>
    </div>
  );
}

export default emAba(NovoFuncionarioPage);
