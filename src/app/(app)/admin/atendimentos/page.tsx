import { exigirAdmin } from "@/lib/auth/dal";
import { PageHeader } from "@/components/layout/PageHeader";
import { AtendimentosAdmin } from "@/components/admin/AtendimentosAdmin";
import { listarAtendimentosAdmin } from "@/services/data/server/atendimentoAdminActions";

export default async function AtendimentosAdminPage() {
  await exigirAdmin();
  return (
    <div className="animar-entrada">
      <PageHeader titulo="Atendimentos no WhatsApp" />
      <AtendimentosAdmin atendimentos={await listarAtendimentosAdmin()} />
    </div>
  );
}
