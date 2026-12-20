-- CreateTable
CREATE TABLE "ConferenciaBancaria" (
    "empresaId" TEXT NOT NULL,
    "contaBancariaId" TEXT NOT NULL,
    "linhaId" TEXT NOT NULL,
    "conferidoPor" TEXT NOT NULL,
    "conferidoEm" TEXT NOT NULL,

    CONSTRAINT "ConferenciaBancaria_pkey" PRIMARY KEY ("contaBancariaId","linhaId")
);

-- CreateIndex
CREATE INDEX "ConferenciaBancaria_empresaId_idx" ON "ConferenciaBancaria"("empresaId");

-- AddForeignKey
ALTER TABLE "ConferenciaBancaria" ADD CONSTRAINT "ConferenciaBancaria_empresaId_fkey" FOREIGN KEY ("empresaId") REFERENCES "Empresa"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ConferenciaBancaria" ADD CONSTRAINT "ConferenciaBancaria_contaBancariaId_fkey" FOREIGN KEY ("contaBancariaId") REFERENCES "ContaBancaria"("id") ON DELETE CASCADE ON UPDATE CASCADE;

