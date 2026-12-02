import { ClientesLista } from "@/components/clientes/ClientesLista";
import { PageHeader } from "@/components/layout/PageHeader";

export default function ClientesPage() {
  return (
    <div className="animar-entrada">
      <PageHeader titulo="Clientes" />
      <ClientesLista />
    </div>
  );
}
