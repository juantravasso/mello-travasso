"use client";

import { emAba } from "@/components/layout/AbasContext";
import Link from "next/link";
import { DepositoVisao } from "@/components/estoque/DepositoVisao";
import { PageHeader } from "@/components/layout/PageHeader";
import { Button } from "@/components/ui/Button";

function DepositoPage() {
  return (
    <div className="animar-entrada">
      <PageHeader
        titulo="Depósito"
        acao={
          <Link href="/estoque">
            <Button tamanho="sm" variante="outline">
              Estoque geral
            </Button>
          </Link>
        }
      />
      <DepositoVisao />
    </div>
  );
}

export default emAba(DepositoPage);
