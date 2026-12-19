import Link from "next/link";
import { Suspense } from "react";
import { Card } from "@/components/ui/Card";
import { PageHeader } from "@/components/layout/PageHeader";
import { TrocarSenhaForm } from "@/components/layout/TrocarSenhaForm";
import { EmpresaForm } from "@/components/layout/EmpresaForm";
import { FormasPagamentoConfig } from "@/components/layout/FormasPagamentoConfig";
import { PreferenciasLembretes } from "@/components/layout/PreferenciasLembretes";
import { PreferenciasComunicacao } from "@/components/layout/PreferenciasComunicacao";
import { VinculoWhatsapp } from "@/components/layout/VinculoWhatsapp";
import { ConviteEmpresa } from "@/components/layout/ConviteEmpresa";
import { MinhaConta } from "@/components/layout/MinhaConta";
import { SairButton } from "@/components/layout/SairButton";
import { SecaoRecolhivel } from "@/components/layout/SecaoRecolhivel";
import { exigirSessao } from "@/lib/auth/dal";
import { obterEmpresaAtual } from "@/services/data/server/empresaActions";

export default async function ConfiguracoesPage({ searchParams }: { searchParams: Promise<{ trocarSenha?: string }> }) {
  const sessao = await exigirSessao();
  const empresa = await obterEmpresaAtual();
  const dono = sessao.papel === "dono";
  const nomeEmpresa = empresa?.nomeFantasia?.trim() || empresa?.razaoSocial || "";
  // Troca de senha obrigatória (senha temporária): abre já aberta, é a única coisa que a pessoa precisa fazer agora.
  const trocaObrigatoria = (await searchParams).trocarSenha === "1";

  return (
    <div className="mx-auto flex max-w-xl flex-col gap-3 animar-entrada">
      <PageHeader titulo="Configurações" />
      <Card className="flex flex-col gap-1">
        <p className="font-medium text-foreground">{sessao.nome}</p>
        <p className="text-sm text-muted">{[sessao.usuarioLogin && `usuário ${sessao.usuarioLogin}`, sessao.email, nomeEmpresa].filter(Boolean).join(" · ")}</p>
      </Card>

      <SecaoRecolhivel titulo="Meus dados" resumo="Nome, usuário de entrada e e-mail">
        <MinhaConta nome={sessao.nome} usuario={sessao.usuarioLogin ?? ""} email={sessao.email ?? ""} empresa={nomeEmpresa} />
      </SecaoRecolhivel>

      <SecaoRecolhivel titulo="Senha" resumo="Trocar a senha de acesso" abertaAoIniciar={trocaObrigatoria}>
        <Suspense fallback={null}>
          <TrocarSenhaForm />
        </Suspense>
      </SecaoRecolhivel>
      <SecaoRecolhivel titulo="WhatsApp" resumo="Falar com o assistente e receber avisos e resumo do dia">
        <VinculoWhatsapp />
      </SecaoRecolhivel>
      <SecaoRecolhivel titulo="Avisos e lembretes" resumo="Quando e por onde você quer ser avisado">
        <PreferenciasLembretes />
        <PreferenciasComunicacao />
      </SecaoRecolhivel>
      {empresa && (
        <SecaoRecolhivel titulo="Dados da empresa" resumo="Nome, endereço, contatos e logotipo">
          <EmpresaForm empresa={empresa} />
        </SecaoRecolhivel>
      )}
      {dono && (
        <SecaoRecolhivel titulo="Equipe e acessos" resumo="Quem usa o sistema, o que cada pessoa vê e o convite">
          <p className="text-sm text-muted">
            Criar, liberar módulos e redefinir senhas fica na tela{" "}
            <Link href="/usuarios" className="font-medium text-primary underline underline-offset-2">
              Usuários
            </Link>
            .
          </p>
          <ConviteEmpresa />
        </SecaoRecolhivel>
      )}
      {dono && (
        <SecaoRecolhivel titulo="Formas de pagamento" resumo="As opções que aparecem ao lançar contas">
          <FormasPagamentoConfig />
        </SecaoRecolhivel>
      )}

      <SairButton />
    </div>
  );
}
