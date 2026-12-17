import { ArrowRight, CalendarCheck, RefreshCw, Sigma, SlidersHorizontal, Users } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router";

import { Criterios } from "../componentes/Criterios";
import { BarraGrupos } from "../componentes/graficos";
import { CartaoLendo, PainelLeitura } from "../componentes/Leitura";
import { Aviso, Botao, CabecalhoPagina, cx } from "../componentes/ui";
import { useSessao } from "../estado/Sessao";
import { dataHora, nota, pct } from "../lib/formato";

/** Botão com os critérios em uso; abre a janela para mudá-los. */
export function BotaoCriterios({ comFrequencia }: { comFrequencia: boolean }) {
  const { criterios } = useSessao();
  const [aberto, setAberto] = useState(false);
  return (
    <>
      <Botao variante="secundario" icone={SlidersHorizontal} onClick={() => setAberto(true)} title="Mudar os critérios da escola">
        Média mínima {nota(criterios.mediaMinima)}
        {comFrequencia && ` · frequência ${pct(criterios.frequenciaMinima, 0)}`}
      </Botao>
      {aberto && <Criterios aoFechar={() => setAberto(false)} />}
    </>
  );
}

export function Turmas() {
  const { dados, analises, coleta, lerDeNovo } = useSessao();
  const lendo = coleta?.situacao === "lendo" ? coleta : null;
  const comFrequencia = analises.some((t) => t.frequenciaGeral !== null);

  return (
    <div className="flex flex-col gap-5">
      <CabecalhoPagina
        titulo="Turmas"
        subtitulo={
          dados ? (
            <>
              {dados.escola ?? "Escola"} · ano letivo {dados.anoLetivo} · {dados.origem === "sige" ? "lido do SIGE em" : "dados de"}{" "}
              {dataHora(dados.geradoEm)}
            </>
          ) : lendo ? (
            "Lendo as notas no SIGE…"
          ) : undefined
        }
        acoes={
          dados && (
            <>
              <BotaoCriterios comFrequencia={comFrequencia} />
              {coleta?.situacao === "pronta" && (
                <Botao variante="secundario" icone={RefreshCw} onClick={lerDeNovo} title="Ler as notas de novo no SIGE">
                  Atualizar notas
                </Botao>
              )}
            </>
          )
        }
      />

      <PainelLeitura />

      {dados?.origem === "exemplo" && (
        <Aviso tom="alerta">
          <strong>Dados fictícios</strong>, só para conhecer o painel. Nenhum estudante real aparece aqui.
        </Aviso>
      )}

      {analises.length === 0 && !lendo ? (
        dados && <p className="text-tinta-2">Nenhuma turma nos dados.</p>
      ) : (
        <ul className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {analises.map((t, i) => {
            const temFrequencia = t.frequenciaGeral !== null;
            return (
              <li key={t.turma.codigo}>
                <Link
                  to={`/turmas/${i}`}
                  className="group flex h-full flex-col gap-4 rounded-xl border border-borda bg-superficie p-5 shadow-xs transition-colors hover:border-marca-500"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <h2 className="text-lg font-semibold text-tinta">{t.turma.nome}</h2>
                      <p className="text-sm text-tinta-2">{[t.turma.serie, t.turma.turno, t.turma.curso].filter(Boolean).join(" · ")}</p>
                    </div>
                    <ArrowRight className="size-5 text-eixo transition-transform group-hover:translate-x-0.5 group-hover:text-marca-600" aria-hidden />
                  </div>
                  <dl className={cx("grid gap-2 text-sm", temFrequencia ? "grid-cols-3" : "grid-cols-2")}>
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
                    {temFrequencia && (
                      <div>
                        <dt className="flex items-center gap-1 text-xs text-tinta-2">
                          <CalendarCheck className="size-3.5" aria-hidden /> Frequência
                        </dt>
                        <dd className="tabular font-semibold text-tinta">{pct(t.frequenciaGeral)}</dd>
                      </div>
                    )}
                  </dl>
                  <BarraGrupos grupos={t.grupos} semDados={t.semDados.length} compacta />
                  <span className="mt-auto text-sm font-medium text-marca-700">Ver retrato da turma</span>
                </Link>
              </li>
            );
          })}
          {lendo && !lendo.atualizando && <CartaoLendo etapa={lendo.etapa} />}
        </ul>
      )}

      {dados?.origem === "sige" && analises.length > 0 && !comFrequencia && (
        <p className="text-xs text-tinta-2">O Mapa de Notas do SIGE não traz faltas, por isso a frequência não aparece no painel.</p>
      )}
    </div>
  );
}
