import { Aba } from "@/components/layout/AbasContext";
import { ClientesLista } from "@/components/clientes/ClientesLista";
import { PageHeader } from "@/components/layout/PageHeader";

function ClientesPage() {
  return (
    <div className="animar-entrada">
      <PageHeader titulo="Clientes" />
      <ClientesLista />
    </div>
  );
}

export default function Pagina() {
  return (
    <Aba>
      <ClientesPage />
    </Aba>
  );
}
