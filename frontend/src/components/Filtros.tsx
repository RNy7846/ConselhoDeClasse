import type { ReactNode } from "react";

import type { PeriodoRef, Recorte } from "../api/tipos";
import { Selecao } from "./ui";

export function BarraFiltros({ children }: { children: ReactNode }) {
  return <div className="mb-5 flex flex-wrap items-end gap-3 rounded-xl border border-borda bg-white px-4 py-3">{children}</div>;
}

export function FiltroRotulo({ rotulo, children }: { rotulo: string; children: ReactNode }) {
  return (
    <label className="flex flex-col gap-1 text-xs font-medium text-tinta-2">
      {rotulo}
      {children}
    </label>
  );
}

export function FiltroPeriodo({
  periodos,
  periodo,
  referencia,
  recorte,
  aoMudarPeriodo,
  aoMudarRecorte,
}: {
  periodos: PeriodoRef[];
  periodo: number | undefined;
  referencia: number | null | undefined;
  recorte: Recorte;
  aoMudarPeriodo: (p: number | undefined) => void;
  aoMudarRecorte: (r: Recorte) => void;
}) {
  const nomeRef = periodos.find((p) => p.ordem === referencia)?.nome;
  return (
    <>
      <FiltroRotulo rotulo="Período de referência">
        <Selecao
          className="h-9 w-72"
          value={periodo ?? ""}
          onChange={(e) => aoMudarPeriodo(e.target.value ? Number(e.target.value) : undefined)}
        >
          <option value="">Último com notas{nomeRef ? ` (${nomeRef})` : ""}</option>
          {periodos.map((p) => (
            <option key={p.id} value={p.ordem}>
              {p.nome}
            </option>
          ))}
        </Selecao>
      </FiltroRotulo>
      <FiltroRotulo rotulo="Recorte">
        <Selecao className="h-9 w-56" value={recorte} onChange={(e) => aoMudarRecorte(e.target.value as Recorte)}>
          <option value="acumulado">Acumulado até o período</option>
          <option value="periodo">Somente o período</option>
        </Selecao>
      </FiltroRotulo>
    </>
  );
}
