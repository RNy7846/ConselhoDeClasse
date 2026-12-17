// Ranking "da pior para a melhor situação": a ordem vem de compararSituacao (analise/turma.ts).
// Serve para priorizar o acompanhamento; não deve ser exposto aos estudantes.

import { Link } from "react-router";

import type { Parametros } from "../analise/motor";
import { motivoCurto } from "../analise/textos";
import { CRITERIOS_RANKING, type AnaliseAluno, type AnaliseTurma } from "../analise/turma";
import { nota, pct } from "../lib/formato";
import { BadgeGrupo, cx } from "./ui";

/** Link para o relatório (na impressão vira texto). Endereços usam posições, nunca matrícula ou nome. */
export function NomeAluno({ a, t, indiceTurma, impressao }: { a: AnaliseAluno; t: AnaliseTurma; indiceTurma: number; impressao: boolean }) {
  if (impressao) return <span className="font-medium text-tinta">{a.nome}</span>;
  return (
    <Link to={`/turmas/${indiceTurma}/alunos/${t.turma.alunos.indexOf(a.aluno)}`} className="font-medium text-marca-700 hover:underline">
      {a.nome}
    </Link>
  );
}

export interface ItemRanking {
  a: AnaliseAluno;
  t: AnaliseTurma;
  indiceTurma: number;
}

/** Texto curto com a ordem dos critérios, para o subtítulo dos quadros de ranking. */
export function explicacaoRanking(): string {
  const [grupo, ...desempates] = CRITERIOS_RANKING;
  return `A ordem considera ${grupo}; dentro de cada grupo, ${desempates.join(", ")}. Use para priorizar o acompanhamento e não mostre a lista aos estudantes.`;
}

function motivo(a: AnaliseAluno, params: Parametros): string {
  if (!a.grupo) return "Sem notas lançadas";
  if (a.grupo === "caminho") return "Dentro do esperado";
  return motivoCurto(a, params);
}

export function TabelaRanking({
  itens,
  params,
  legenda,
  impressao = false,
  mostrarTurma = false,
}: {
  itens: readonly ItemRanking[];
  params: Parametros;
  legenda: string;
  impressao?: boolean;
  mostrarTurma?: boolean;
}) {
  if (!itens.length) return <p className="px-4 py-3 text-sm text-tinta-2">Nenhum estudante.</p>;
  const comFrequencia = itens.some(({ a }) => a.resumo.frequenciaGeral !== null);
  return (
    <div className="relative overflow-x-auto">
      <table className={cx("w-full text-sm print:min-w-0", comFrequencia ? "min-w-[760px]" : "min-w-[680px]")}>
        <caption className="sr-only">{legenda}</caption>
        <thead>
          <tr className="border-b border-grade text-left text-xs text-tinta-2">
            <th scope="col" className="px-4 py-2 text-right font-medium">
              Nº
            </th>
            <th scope="col" className="px-3 py-2 font-medium">
              Estudante
            </th>
            {mostrarTurma && (
              <th scope="col" className="px-3 py-2 font-medium">
                Turma
              </th>
            )}
            <th scope="col" className="px-3 py-2 font-medium">
              Situação
            </th>
            <th scope="col" className="px-3 py-2 text-center font-medium">
              Média geral
            </th>
            {comFrequencia && (
              <th scope="col" className="px-3 py-2 text-center font-medium">
                Frequência
              </th>
            )}
            <th scope="col" className="px-3 py-2 text-center font-medium" title="Disciplinas com média ou frequência abaixo da mínima, ou limite de faltas ultrapassado">
              Disciplinas críticas
            </th>
            <th scope="col" className="px-3 py-2 text-center font-medium" title="Disciplinas com média ou frequência perto do limite">
              No limite
            </th>
            <th scope="col" className="px-3 py-2 font-medium">
              Principal motivo
            </th>
          </tr>
        </thead>
        <tbody>
          {itens.map(({ a, t, indiceTurma }, i) => {
            const freqBaixa = a.resumo.frequenciaGeral !== null && a.resumo.frequenciaGeral < params.frequenciaMinima - 1e-9;
            const mediaBaixa = a.resumo.mediaGeral !== null && a.resumo.mediaGeral < params.mediaMinima - 1e-9;
            return (
              <tr key={`${indiceTurma}-${a.aluno.matricula}`} className="border-b border-grade last:border-0">
                <td className="tabular px-4 py-2 text-right text-tinta-2">{i + 1}º</td>
                <th scope="row" className="px-3 py-2 text-left font-normal">
                  <NomeAluno a={a} t={t} indiceTurma={indiceTurma} impressao={impressao} />
                </th>
                {mostrarTurma && <td className="whitespace-nowrap px-3 py-2 text-tinta-2">{t.turma.nome}</td>}
                <td className="px-3 py-2">
                  <BadgeGrupo grupo={a.grupo} />
                </td>
                <td className={cx("tabular px-3 py-2 text-center", mediaBaixa && "font-semibold text-tinta")}>{nota(a.resumo.mediaGeral)}</td>
                {comFrequencia && <td className={cx("tabular px-3 py-2 text-center", freqBaixa && "font-semibold text-tinta")}>{pct(a.resumo.frequenciaGeral)}</td>}
                <td className="tabular px-3 py-2 text-center">{a.grupo ? a.resumo.disciplinasVermelho : "—"}</td>
                <td className="tabular px-3 py-2 text-center">{a.grupo ? a.resumo.disciplinasAmarelo : "—"}</td>
                <td className="px-3 py-2 text-xs text-tinta-2">{motivo(a, params)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
