import { Aba } from "@/components/layout/AbasContext";
import { TelaContas } from "@/components/contas/TelaContas";

function ContasAPagarPage() {
  return <TelaContas tipo="pagar" />;
}

export default function Pagina() {
  return (
    <Aba>
      <ContasAPagarPage />
    </Aba>
  );
}
