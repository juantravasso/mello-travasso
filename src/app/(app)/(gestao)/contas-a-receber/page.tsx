import { Aba } from "@/components/layout/AbasContext";
import { TelaContas } from "@/components/contas/TelaContas";

function ContasAReceberPage() {
  return <TelaContas tipo="receber" />;
}

export default function Pagina() {
  return (
    <Aba>
      <ContasAReceberPage />
    </Aba>
  );
}
