"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { AcessoTemporario, ListaUsuariosEmpresa, ResultadoAction, SituacaoUsuarioEmpresa, UsuarioEmpresaItem } from "@/types";
import { usuariosEmpresaRepositorio as repo } from "@/services/data";
import { formatarDataHora } from "@/lib/formatadores";
import { mensagemDeErro } from "@/lib/mensagemErroAcao";
import { sugerirUsuarioLogin } from "@/lib/auth/usuarioLogin";
import { TabelaCadastro, type Coluna } from "@/components/erp/TabelaCadastro";
import { TelaModulo } from "@/components/erp/TelaModulo";
import { IconePessoas } from "@/components/layout/icones";
import { Input } from "@/components/ui/Input";
import { Modal } from "@/components/ui/Modal";
import { rotuloDoModulo, type ModuloChave } from "@/lib/auth/modulos";
import { PainelConfirmacao } from "@/components/admin/PainelConfirmacao";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { EnviarAcessoWhatsapp } from "./EnviarAcessoWhatsapp";
import { DesempenhoUsuario } from "@/components/relatorios/DesempenhoUsuario";
import { SeletorModulos } from "./SeletorModulos";

const SITUACAO: Record<SituacaoUsuarioEmpresa, { rotulo: string; tom: "success" | "warning" | "danger" | "neutral" }> = {
  ativo: { rotulo: "Ativo", tom: "success" },
  aguardando_primeiro_acesso: { rotulo: "Aguardando primeiro acesso", tom: "warning" },
  senha_temporaria_vencida: { rotulo: "Senha temporária vencida", tom: "danger" },
  desativado: { rotulo: "Desativado", tom: "neutral" },
  bloqueado: { rotulo: "Bloqueado pela plataforma", tom: "danger" },
};

type Painel = { usuarioId: string; tipo: "redefinir" | "modulos" } | null;

const COLUNAS: Coluna<UsuarioEmpresaItem>[] = [
  { titulo: "Nome", celula: (u) => <span className="text-primary">{u.voce ? `${u.nome} (você)` : u.nome}</span>, valor: (u) => u.nome },
  { titulo: "Usuário", celula: (u) => <span className="font-mono">{u.usuario ?? "—"}</span>, valor: (u) => u.usuario ?? "" },
  { titulo: "Acesso", celula: (u) => (u.papel === "dono" ? "Tudo (responsável)" : resumoModulos(u.modulos)), valor: (u) => (u.papel === "dono" ? 99 : u.modulos.length) },
  { titulo: "Situação", celula: (u) => <Badge tom={SITUACAO[u.situacao].tom}>{SITUACAO[u.situacao].rotulo}</Badge>, valor: (u) => SITUACAO[u.situacao].rotulo },
  { titulo: "Atividade", celula: (u) => <span className="text-muted">{textoAtividade(u)}</span>, valor: (u) => u.ultimoAcessoEm ?? "" },
];

/** Só o dono vê isto (a página nem renderiza para membros; as ações também recusam no servidor). */
export function UsuariosEmpresa() {
  const [lista, setLista] = useState<ListaUsuariosEmpresa | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [painel, setPainel] = useState<Painel>(null);
  const [abertoId, setAbertoId] = useState<string | null>(null);
  const [incluindo, setIncluindo] = useState(false);
  const [desempenho, setDesempenho] = useState<UsuarioEmpresaItem | null>(null);
  const [acessoNovo, setAcessoNovo] = useState<{ titulo: string; acesso: AcessoTemporario } | null>(null);
  const quadroDoAcesso = useRef<HTMLDivElement>(null);

  // O quadro com a senha nasce no topo da lista; quem clicou em "Redefinir" lá embaixo precisa vê-lo aparecer.
  useEffect(() => {
    if (acessoNovo) quadroDoAcesso.current?.scrollIntoView({ behavior: "smooth", block: "center" });
  }, [acessoNovo]);

  const carregar = useCallback(async () => {
    const resultado = await repo.listar();
    if (!resultado.ok) throw new Error(resultado.mensagem);
    setLista(resultado.dados);
  }, []);

  useEffect(() => {
    carregar().catch((e) => setErro(mensagemDeErro(e)));
  }, [carregar]);

  async function executar<T>(acao: () => Promise<ResultadoAction<T>>, aoSucesso?: (dados: T) => void): Promise<boolean> {
    setOcupado(true);
    setErro(null);
    try {
      const resultado = await acao();
      if (!resultado.ok) {
        setErro(resultado.mensagem);
        return false;
      }
      aoSucesso?.(resultado.dados);
      await carregar();
      return true;
    } catch (e) {
      setErro(mensagemDeErro(e));
      return false;
    } finally {
      setOcupado(false);
    }
  }

  const aberto = lista?.usuarios.find((u) => u.id === abertoId);
  const abrir = (u: UsuarioEmpresaItem) => {
    setErro(null);
    setPainel(null);
    setAbertoId(u.id);
  };
  const avisoDeErro = erro && (
    <p role="alert" className="rounded-lg border border-danger bg-danger-bg px-3 py-2 text-sm text-danger">
      {erro}
    </p>
  );

  return (
    <TelaModulo
      titulo="Usuários"
      icone={<IconePessoas />}
      acoes={
        <Button
          tamanho="sm"
          disabled={!lista || lista.usuarios.length >= lista.limite}
          onClick={() => {
            setErro(null);
            setIncluindo(true);
          }}
        >
          + Incluir usuário
        </Button>
      }
    >
      <p className="text-sm text-muted">
        Cada pessoa entra com o nome da empresa, o próprio usuário e a senha, e o nome dela aparece em tudo o que lançar ou movimentar.
      </p>
      {!incluindo && !aberto && avisoDeErro}

      {acessoNovo && (
        <div ref={quadroDoAcesso} role="status" className="flex flex-col gap-2 rounded-lg border border-success bg-success-bg px-3 py-3 text-sm">
          <p className="font-medium text-success">{acessoNovo.titulo}: passe estes dados para {acessoNovo.acesso.nome}</p>
          <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-foreground">
            <dt className="text-muted">Empresa</dt>
            <dd className="break-words font-medium">{acessoNovo.acesso.empresa}</dd>
            <dt className="text-muted">Usuário</dt>
            <dd className="font-mono font-medium">{acessoNovo.acesso.usuario}</dd>
            <dt className="text-muted">Senha inicial</dt>
            <dd className="font-mono font-medium">{acessoNovo.acesso.senhaTemporaria}</dd>
            <dt className="text-muted">Acesso a</dt>
            <dd>{acessoNovo.acesso.modulos.map(rotuloDoModulo).join(", ")}</dd>
          </dl>
          <p className="text-muted">
            A pessoa só entra no sistema depois de escolher uma senha só dela. A senha inicial vale por {acessoNovo.acesso.validadeDias} dias; depois
            disso é preciso redefinir o acesso. Esta mensagem some quando você sair desta tela.
          </p>
          <EnviarAcessoWhatsapp acesso={acessoNovo.acesso} />
          <Button type="button" tamanho="sm" variante="ghost" className="w-fit" onClick={() => setAcessoNovo(null)}>
            Entendi
          </Button>
        </div>
      )}

      {!lista ? (
        <div className="h-16 animate-pulse rounded-lg bg-surface-2" aria-busy="true" />
      ) : (
        <TabelaCadastro
          linhas={lista.usuarios}
          colunas={COLUNAS}
          principal={0}
          aoAbrir={abrir}
          aoClicarPrincipal={setDesempenho}
          cartao={(u) => (
            <button type="button" className="w-full text-left" onClick={() => abrir(u)}>
              <Card className="flex flex-col gap-1 p-3">
                <span className="flex flex-wrap items-center gap-2 font-medium">
                  {u.nome}
                  <Badge tom={SITUACAO[u.situacao].tom}>{SITUACAO[u.situacao].rotulo}</Badge>
                </span>
                <span className="text-sm text-muted">{u.papel === "dono" ? "Acesso a tudo" : resumoModulos(u.modulos)}</span>
              </Card>
            </button>
          )}
        />
      )}

      {desempenho && (
        <DesempenhoUsuario
          usuarioId={desempenho.id}
          nome={desempenho.nome}
          onFechar={() => setDesempenho(null)}
          aoGerenciar={() => {
            setDesempenho(null);
            abrir(desempenho);
          }}
        />
      )}

      {aberto && lista && (
        <Modal titulo={aberto.nome} onFechar={() => setAbertoId(null)}>
          {avisoDeErro}
          <Button
            tamanho="sm"
            variante="outline"
            className="mb-2"
            onClick={() => {
              setAbertoId(null);
              setDesempenho(aberto);
            }}
          >
            Ver desempenho
          </Button>
          <ul>
            <LinhaUsuario
              usuario={aberto}
              ocupado={ocupado}
              painel={painel?.usuarioId === aberto.id ? painel.tipo : null}
              modulosDisponiveis={lista.modulosDisponiveis}
              aoPedir={(tipo) => setPainel({ usuarioId: aberto.id, tipo })}
              aoCancelar={() => setPainel(null)}
              aoSalvarModulos={async (modulos, senhaDoDono) => {
                if (modulos.length === 0) {
                  setErro("Escolha ao menos um módulo para esta pessoa.");
                  return;
                }
                const ok = await executar(() => repo.alterarModulos(aberto.id, modulos, senhaDoDono));
                if (ok) setPainel(null);
              }}
              aoRedefinir={async (senhaDoDono) => {
                const ok = await executar(
                  () => repo.redefinirAcesso(aberto.id, senhaDoDono),
                  (acesso) => {
                    setAcessoNovo({ titulo: "Acesso redefinido", acesso });
                    setAbertoId(null);
                  },
                );
                if (ok) setPainel(null);
              }}
              aoDesativar={() => executar(() => repo.desativar(aberto.id))}
              aoReativar={() => executar(() => repo.reativar(aberto.id))}
            />
          </ul>
        </Modal>
      )}

      {incluindo && lista && (
        <Modal titulo="Incluir usuário" onFechar={() => setIncluindo(false)}>
          {avisoDeErro}
          <NovoUsuario
            disponiveis={lista.modulosDisponiveis}
            ocupado={ocupado}
            aoCancelar={() => setIncluindo(false)}
            aoCriar={async (dados, senhaDoDono) => {
              const ok = await executar(
                () => repo.criar(dados, senhaDoDono),
                (acesso) => setAcessoNovo({ titulo: "Usuário criado", acesso }),
              );
              if (ok) setIncluindo(false);
            }}
          />
        </Modal>
      )}
    </TelaModulo>
  );
}

function NovoUsuario({
  disponiveis,
  ocupado,
  aoCriar,
  aoCancelar,
}: {
  disponiveis: ModuloChave[];
  ocupado: boolean;
  aoCriar: (dados: { nome: string; usuario: string; email: string; modulos: ModuloChave[] }, senhaDoDono: string) => void;
  aoCancelar: () => void;
}) {
  const [nome, setNome] = useState("");
  // Enquanto a pessoa não mexe no usuário, ele acompanha o primeiro nome.
  const [usuario, setUsuario] = useState<string | null>(null);
  const [email, setEmail] = useState("");
  const [modulos, setModulos] = useState<ModuloChave[]>([]);
  const login = usuario ?? sugerirUsuarioLogin(nome);

  return (
    <div className="flex flex-col gap-3">
      <Input label="Nome e sobrenome" value={nome} onChange={(e) => setNome(e.target.value)} maxLength={120} autoFocus />
      <Input label="Usuário para entrar" value={login} onChange={(e) => setUsuario(e.target.value)} autoCapitalize="none" spellCheck={false} />
      <Input label="E-mail (opcional)" type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
      <SeletorModulos disponiveis={disponiveis} selecionados={modulos} aoMudar={setModulos} desabilitado={ocupado} />
      <PainelConfirmacao
        rotuloBotao="Criar usuário"
        focar={false}
        ocupado={ocupado || nome.trim().length < 3 || !login || modulos.length === 0}
        aoConfirmar={(_motivo, senhaDoDono) => aoCriar({ nome, usuario: login, email, modulos }, senhaDoDono)}
        aoCancelar={aoCancelar}
      />
    </div>
  );
}

function resumoModulos(modulos: ModuloChave[]): string {
  if (modulos.length === 0) return "nenhum módulo";
  const nomes = modulos.map(rotuloDoModulo);
  return nomes.length <= 3 ? nomes.join(", ") : `${nomes.slice(0, 3).join(", ")} e mais ${nomes.length - 3}`;
}

/** A atividade vem das sessões abertas: ao sair, a sessão some, então "sem sessão" não quer dizer que nunca entrou. */
function textoAtividade(u: UsuarioEmpresaItem): string {
  if (u.ultimoAcessoEm) return `Última atividade em ${formatarDataHora(u.ultimoAcessoEm)}`;
  if (u.situacao === "aguardando_primeiro_acesso" || u.situacao === "senha_temporaria_vencida") return "Ainda não entrou";
  return "Sem sessão aberta agora";
}

function LinhaUsuario({
  usuario: u,
  ocupado,
  painel,
  modulosDisponiveis,
  aoPedir,
  aoCancelar,
  aoSalvarModulos,
  aoRedefinir,
  aoDesativar,
  aoReativar,
}: {
  usuario: UsuarioEmpresaItem;
  ocupado: boolean;
  painel: "redefinir" | "modulos" | null;
  modulosDisponiveis: ModuloChave[];
  aoPedir: (tipo: "redefinir" | "modulos") => void;
  aoCancelar: () => void;
  aoSalvarModulos: (modulos: ModuloChave[], senhaDoDono: string) => void;
  aoRedefinir: (senhaDoDono: string) => void;
  aoDesativar: () => void;
  aoReativar: () => void;
}) {
  const situacao = SITUACAO[u.situacao];
  const membro = u.papel === "membro" && !u.voce;
  const [escolhidos, setEscolhidos] = useState<ModuloChave[]>(u.modulos);
  return (
    <li className="flex flex-col gap-2 py-3 first:pt-0">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <span className="font-medium text-foreground">{u.nome}</span>
        {u.voce && <Badge tom="neutral">Você</Badge>}
        {u.papel === "dono" && !u.voce && <Badge tom="neutral">Responsável</Badge>}
        <Badge tom={situacao.tom}>{situacao.rotulo}</Badge>
      </div>
      <p className="break-all text-sm text-muted">{[u.usuario && `usuário ${u.usuario}`, u.email].filter(Boolean).join(" · ") || "—"}</p>
      <p className="text-xs text-muted">{textoAtividade(u)}</p>
      <p className="text-xs text-muted">{u.papel === "dono" ? "Acesso a todos os módulos" : `Acesso: ${resumoModulos(u.modulos)}`}</p>
      {membro && (
        <div className="flex flex-wrap gap-2">
          {u.situacao === "desativado" ? (
            <Button type="button" tamanho="sm" variante="outline" disabled={ocupado} onClick={aoReativar}>
              Reativar
            </Button>
          ) : (
            <>
              <Button
                type="button"
                tamanho="sm"
                variante="outline"
                disabled={ocupado}
                onClick={() => {
                  setEscolhidos(u.modulos);
                  aoPedir("modulos");
                }}
              >
                Editar módulos
              </Button>
              <Button type="button" tamanho="sm" variante="outline" disabled={ocupado} onClick={() => aoPedir("redefinir")}>
                Redefinir acesso
              </Button>
              <Button type="button" tamanho="sm" variante="ghost" disabled={ocupado} onClick={aoDesativar}>
                Desativar
              </Button>
            </>
          )}
        </div>
      )}
      {painel === "redefinir" && (
        <PainelConfirmacao
          rotuloBotao="Redefinir acesso"
          ocupado={ocupado}
          aoConfirmar={(_motivo, senhaDoDono) => aoRedefinir(senhaDoDono)}
          aoCancelar={aoCancelar}
        />
      )}
      {painel === "modulos" && (
        <div className="flex flex-col gap-3 border-t border-border pt-3">
          <SeletorModulos disponiveis={modulosDisponiveis} selecionados={escolhidos} aoMudar={setEscolhidos} desabilitado={ocupado} />
          <PainelConfirmacao
            rotuloBotao="Salvar módulos"
            ocupado={ocupado}
            aoConfirmar={(_motivo, senhaDoDono) => aoSalvarModulos(escolhidos, senhaDoDono)}
            aoCancelar={aoCancelar}
          />
        </div>
      )}
    </li>
  );
}
