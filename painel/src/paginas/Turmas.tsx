import { ArrowRight, CalendarCheck, Sigma, Users } from "lucide-react";
import { Link } from "react-router";

import { BarraGrupos } from "../componentes/graficos";
import { Aviso, CabecalhoPagina, Etiqueta } from "../componentes/ui";
import { useSessao } from "../estado/Sessao";
import { dataHora, nota, pct } from "../lib/formato";

export function Turmas() {
  const { dados, analises, criterios } = useSessao();
  if (!dados) return null;
  return (
    <div className="flex flex-col gap-5">
      <CabecalhoPagina
        titulo="Turmas"
        subtitulo={
          <>
            {dados.escola ?? "Escola"} · ano letivo {dados.anoLetivo} · dados de {dataHora(dados.geradoEm)}
          </>
        }
        acoes={
          <Etiqueta tom="neutro">
            Critérios: média {nota(criterios.mediaMinima)} · frequência {pct(criterios.frequenciaMinima, 0)}
          </Etiqueta>
        }
      />
      {dados.origem === "exemplo" && (
        <Aviso tom="alerta">
          Estes são <strong>dados fictícios</strong>, gerados para demonstrar o painel. Nenhum estudante real aparece aqui.
        </Aviso>
      )}
      {analises.length === 0 ? (
        <p className="text-tinta-2">Nenhuma turma nos dados.</p>
      ) : (
        <ul className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {analises.map((t, i) => (
            <li key={t.turma.codigo}>
              <Link
                to={`/turmas/${i}`}
                className="group flex h-full flex-col gap-3 rounded-xl border border-borda bg-superficie p-5 shadow-xs transition-colors hover:border-marca-500"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h2 className="text-lg font-semibold text-tinta">{t.turma.nome}</h2>
                    <p className="text-sm text-tinta-2">{[t.turma.serie, t.turma.turno, t.turma.curso].filter(Boolean).join(" · ")}</p>
                  </div>
                  <ArrowRight className="size-5 text-eixo transition-transform group-hover:translate-x-0.5 group-hover:text-marca-600" aria-hidden />
                </div>
                <dl className="grid grid-cols-3 gap-2 text-sm">
                  <div>
                    <dt className="flex items-center gap-1 text-xs text-tinta-2">
                      <Users className="size-3.5" aria-hidden /> Estudantes
                    </dt>
                    <dd className="tabular font-semibold text-tinta">{t.alunos.length}</dd>
                  </div>
                  <div>
                    <dt className="flex items-center gap-1 text-xs text-tinta-2">
                      <Sigma className="size-3.5" aria-hidden /> Média
                    </dt>
                    <dd className="tabular font-semibold text-tinta">{nota(t.mediaGeral)}</dd>
                  </div>
                  <div>
                    <dt className="flex items-center gap-1 text-xs text-tinta-2">
                      <CalendarCheck className="size-3.5" aria-hidden /> Frequência
                    </dt>
                    <dd className="tabular font-semibold text-tinta">{pct(t.frequenciaGeral)}</dd>
                  </div>
                </dl>
                <BarraGrupos grupos={t.grupos} semDados={t.semDados.length} compacta />
                <span className="mt-auto text-sm font-medium text-marca-700">Ver retrato da turma</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
