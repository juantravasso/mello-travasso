import { redirect } from "next/navigation";
import { UsuariosEmpresa } from "@/components/layout/UsuariosEmpresa";
import { exigirSessao } from "@/lib/auth/dal";

// Fora de (gestao) de propósito: quem está no plano sem gestão também precisa administrar os acessos.
export default async function Pagina() {
  const sessao = await exigirSessao("/usuarios");
  if (sessao.papel !== "dono") redirect("/configuracoes");
  return <UsuariosEmpresa />;
}
