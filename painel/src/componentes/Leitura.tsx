import { Loader2 } from "lucide-react";
import { Link, NavLink } from "react-router";

import { useSessao, type EstadoColeta } from "../estado/Sessao";
import { BarraProgresso, CaixaErro } from "./ui";

/** "Turma 3 de 8", ou "Preparando" antes de saber quantas turmas há. */
export function textoTurmaAtual(coleta: EstadoColeta): string {
  if (!coleta.totalTurmas) return "Preparando";
  return `Turma ${Math.min(coleta.turmasLidas + 1, coleta.totalTurmas)} de ${coleta.totalTurmas}`;
}

function percentual(coleta: EstadoColeta): number {
  return coleta.total ? Math.round((coleta.feitos * 100) / coleta.total) : 0;
}

/** Andamento da leitura das notas no topo da lista de turmas (some quando termina). */
export function PainelLeitura() {
  const { coleta, lerDeNovo } = useSessao();
  if (!coleta || coleta.situacao === "pronta") return null;

  if (coleta.situacao === "falhou") {
    return (
      <div className="flex flex-col gap-2">
        <CaixaErro erro={coleta.erro} aoTentar={lerDeNovo} />
        <p className="text-xs text-tinta-2">
          Se o erro continuar, abra o{" "}
          <Link to="/sige" className="font-medium text-marca-700 underline">
            diagnóstico do SIGE
          </Link>{" "}
          e envie o resultado para quem cuida do painel.
        </p>
      </div>
    );
  }

  const valor = percentual(coleta);
  return (
    <section aria-label="Leitura das notas" className="rounded-xl border border-marca-100 bg-marca-50/60 px-5 py-4">
      <div className="flex items-center justify-between gap-3">
        <p className="flex items-center gap-2 font-medium text-tinta">
          <Loader2 className="size-4 animate-spin text-marca-600" aria-hidden />
          Lendo as notas no SIGE
        </p>
        <span className="tabular text-sm text-tinta-2">{valor}%</span>
      </div>
      <div className="mt-3">
        <BarraProgresso valor={valor} rotulo="Andamento da leitura das notas" />
      </div>
      <p className="mt-2 text-sm text-tinta-2" aria-live="polite">
        {textoTurmaAtual(coleta)} · {coleta.etapa}.{" "}
        {coleta.atualizando
          ? "As notas abaixo continuam valendo até a leitura nova terminar."
          : "As turmas aparecem abaixo assim que ficam prontas."}
      </p>
    </section>
  );
}

/** Faixa fina nas outras páginas enquanto a leitura continua. */
export function FaixaLeitura() {
  const { coleta } = useSessao();
  if (coleta?.situacao !== "lendo") return null;
  return (
    <div className="border-b border-marca-100 bg-marca-50 print:hidden" aria-live="polite">
      <p className="mx-auto flex max-w-7xl items-center gap-2 px-4 py-2 text-sm text-marca-800 sm:px-6">
        <Loader2 className="size-3.5 animate-spin" aria-hidden />
        Lendo as notas no SIGE ({textoTurmaAtual(coleta).toLowerCase()}, {percentual(coleta)}%).
        <NavLink to="/turmas" className="font-medium underline">
          Ver andamento
        </NavLink>
      </p>
    </div>
  );
}

/** Lugar da próxima turma na grade enquanto ela é lida. */
export function CartaoLendo({ etapa }: { etapa: string }) {
  const turma = etapa.split(" · ")[0];
  return (
    <li
      aria-hidden
      className="flex h-full min-h-48 flex-col gap-3 rounded-xl border border-dashed border-borda bg-superficie/60 p-5 motion-safe:animate-pulse"
    >
      <div className="h-5 w-32 rounded bg-grade" />
      <div className="h-4 w-44 rounded bg-grade" />
      <p className="mt-auto flex items-center gap-2 text-sm text-tinta-2">
        <Loader2 className="size-4 animate-spin" />
        {turma && turma !== etapa ? `Lendo ${turma}…` : "Lendo a próxima turma…"}
      </p>
    </li>
  );
}
