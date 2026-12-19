import { Aba } from "@/components/layout/AbasContext";
import { FornecedoresLista } from "@/components/fornecedores/FornecedoresLista";
import { PageHeader } from "@/components/layout/PageHeader";

function FornecedoresPage() {
  return (
    <div className="animar-entrada">
      <PageHeader titulo="Fornecedores" />
      <FornecedoresLista />
    </div>
  );
}

export default function Pagina() {
  return (
    <Aba>
      <FornecedoresPage />
    </Aba>
  );
}
