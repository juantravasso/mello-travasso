import { Aba } from "@/components/layout/AbasContext";
import { ClientesLista } from "@/components/clientes/ClientesLista";

export default function Pagina() {
  return (
    <Aba>
      <ClientesLista />
    </Aba>
  );
}
