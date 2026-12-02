import type { Cliente } from "@/types";
import { Card } from "@/components/ui/Card";
import { formatarCodigoCliente } from "@/lib/clientes";
import { formatarCpfCnpj } from "@/lib/documento";
import { formatarTelefone } from "@/lib/rede/texto";

export function ClienteCard({ cliente, onClick }: { cliente: Cliente; onClick: () => void }) {
  const nome = cliente.nomeFantasia && cliente.nomeFantasia !== cliente.razaoSocial ? cliente.nomeFantasia : null;
  const local = [cliente.cidade, cliente.estado].filter(Boolean).join("/");
  return (
    <button type="button" onClick={onClick} className="text-left">
      <Card className="flex items-center gap-3">
        <div className="flex h-11 w-11 flex-shrink-0 items-center justify-center rounded-full bg-primary/15 text-sm font-semibold text-primary">
          {cliente.razaoSocial
            .split(" ")
            .slice(0, 2)
            .map((parte) => parte[0])
            .join("")
            .toUpperCase()}
        </div>
        <div className="min-w-0 flex-1">
          <p className="truncate font-medium">{cliente.razaoSocial}</p>
          {nome && <p className="truncate text-sm text-muted">{nome}</p>}
          <p className="truncate text-sm tabular-nums text-muted">
            {formatarCpfCnpj(cliente.documento)}
            {local && ` · ${local}`}
          </p>
          {cliente.telefone && <p className="truncate text-sm tabular-nums text-muted">{formatarTelefone(cliente.telefone)}</p>}
        </div>
        <span className="flex-shrink-0 self-start text-xs tabular-nums text-muted">{formatarCodigoCliente(cliente.codigo)}</span>
      </Card>
    </button>
  );
}
