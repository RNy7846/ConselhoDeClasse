import { CalendarClock, Database, OctagonAlert, Percent, RefreshCw, TrendingDown, TriangleAlert, Users } from "lucide-react";
import { useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";

import { catalogo, painel } from "../api/endpoints";
import type { Recorte } from "../api/tipos";
import { useAplicacao } from "../app/Contexto";
import { useSessao } from "../auth/Sessao";
import { BarraFiltros, FiltroPeriodo, FiltroRotulo } from "../components/Filtros";
import { BarrasSemaforoTurmas, MapaCalor, type MetricaMapa } from "../components/graficos";
import { Abas, BadgeSemaforo, Botao, CabecalhoPagina, CaixaErro, Carregando, Cartao, Indicador, Selecao, Vazio } from "../components/ui";
import { nota, pct } from "../lib/formato";
import { useRecurso } from "../lib/useRecurso";

function numeroParam(valor: string | null): number | undefined {
  const n = Number(valor);
  return valor && Number.isInteger(n) && n > 0 ? n : undefined;
}

export function VisaoGeral() {
  const { ano, versaoDados, abrirSync } = useAplicacao();
  const { tem } = useSessao();
  const navegar = useNavigate();
  const [busca, setBusca] = useSearchParams();
  const periodo = numeroParam(busca.get("periodo"));
  const cursoId = numeroParam(busca.get("curso"));
  const recorte: Recorte = busca.get("recorte") === "periodo" ? "periodo" : "acumulado";
  const [metrica, setMetrica] = useState<MetricaMapa>("percentual_abaixo");

  const definir = (chave: string, valor: string | number | undefined) =>
    setBusca(
      (b) => {
        const nova = new URLSearchParams(b);
        if (valor === undefined || valor === "") nova.delete(chave);
        else nova.set(chave, String(valor));
        return nova;
      },
      { replace: true },
    );

  const cursos = useRecurso((s) => catalogo.cursos({ sinal: s }), [versaoDados]);
  const dados = useRecurso(
    (s) => painel.visaoGeral({ ano_letivo: ano ?? undefined, periodo, recorte, curso_id: cursoId }, { sinal: s }),
    [ano, periodo, recorte, cursoId, versaoDados],
    ano !== null,
  );
  const v = dados.dados;
  const k = v?.kpis;

  return (
    <>
      <CabecalhoPagina
        titulo="Visão geral"
        subtitulo={v ? `Ano letivo ${v.ano_letivo} · ${k?.alunos ?? 0} alunos com matrícula ativa` : "Indicadores da escola"}
      />
      <BarraFiltros>
        <FiltroPeriodo
          periodos={v?.periodos ?? []}
          periodo={periodo}
          referencia={v?.periodo_referencia}
          recorte={recorte}
          aoMudarPeriodo={(p) => definir("periodo", p)}
          aoMudarRecorte={(r) => definir("recorte", r === "acumulado" ? undefined : r)}
        />
        {(cursos.dados?.length ?? 0) > 1 && (
          <FiltroRotulo rotulo="Curso">
            <Selecao className="h-9 w-64" value={cursoId ?? ""} onChange={(e) => definir("curso", e.target.value || undefined)}>
              <option value="">Todos os cursos</option>
              {cursos.dados?.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.nome}
                </option>
              ))}
            </Selecao>
          </FiltroRotulo>
        )}
      </BarraFiltros>

      {dados.erro && <CaixaErro erro={dados.erro} aoTentar={dados.recarregar} className="mb-4" />}
      {dados.carregando && !v && <Carregando />}

      {v && k && k.alunos === 0 && (
        <Cartao>
          <Vazio
            icone={Database}
            titulo="Ainda não há dados para este filtro"
            acao={
              tem("gestao") ? (
                <Botao variante="primario" icone={RefreshCw} onClick={() => abrirSync()}>
                  Sincronizar com o SIGE
                </Botao>
              ) : undefined
            }
          >
            {tem("gestao")
              ? "Faça a primeira sincronização para carregar turmas, notas e faltas."
              : "Peça à gestão para sincronizar os dados do SIGE ou verifique seus vínculos de turma."}
          </Vazio>
        </Cartao>
      )}

      {v && k && k.alunos > 0 && (
        <div className={dados.carregando ? "opacity-60 transition-opacity" : undefined}>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
            <Indicador rotulo="Alunos ativos" valor={k.alunos} icone={Users} />
            <Indicador
              rotulo="Risco alto"
              valor={k.vermelho}
              icone={OctagonAlert}
              tom="vermelho"
              detalhe={`${pct((k.vermelho * 100) / k.alunos, 0)} dos alunos`}
            />
            <Indicador
              rotulo="Atenção"
              valor={k.amarelo}
              icone={TriangleAlert}
              tom="amarelo"
              detalhe={`${pct((k.amarelo * 100) / k.alunos, 0)} dos alunos`}
            />
            <Indicador rotulo="Média geral" valor={nota(k.media_geral)} detalhe={`Mínima ${nota(v.parametros.media_minima)}`} />
            <Indicador
              rotulo="Frequência geral"
              valor={pct(k.frequencia_geral)}
              icone={Percent}
              detalhe={`Mínima ${pct(v.parametros.frequencia_minima, 0)}`}
            />
            <Indicador
              rotulo="Quedas bruscas"
              valor={k.alunos_com_queda}
              icone={TrendingDown}
              detalhe={`${k.alertas_queda} alerta(s) · ${k.notas_pendentes} nota(s) pendente(s)`}
            />
          </div>

          <div className="mt-5 grid gap-5 xl:grid-cols-5">
            <Cartao
              className="xl:col-span-3"
              titulo="Mapa de calor: turma × disciplina"
              subtitulo="Clique em uma célula para abrir a turma filtrada pela disciplina."
            >
              <div className="mb-3">
                <Abas
                  abas={[
                    { valor: "percentual_abaixo", rotulo: "% abaixo da média" },
                    { valor: "media", rotulo: "Média da turma" },
                  ]}
                  atual={metrica}
                  aoMudar={setMetrica}
                />
              </div>
              <MapaCalor
                turmas={v.mapa_calor.turmas}
                disciplinas={v.mapa_calor.disciplinas}
                celulas={v.mapa_calor.celulas}
                parametros={v.parametros}
                metrica={metrica}
                aoClicar={(t, d) => navegar(`/turmas/${t}?disciplina=${d}${periodo ? `&periodo=${periodo}` : ""}`)}
              />
            </Cartao>
            <Cartao className="xl:col-span-2" titulo="Situação por turma" subtitulo="Número de alunos em cada faixa do semáforo.">
              <BarrasSemaforoTurmas turmas={v.turmas} aoClicar={(id) => navegar(`/turmas/${id}`)} />
            </Cartao>
          </div>

          <div className="mt-5 grid gap-5 xl:grid-cols-5">
            <Cartao className="xl:col-span-3" titulo="Alunos prioritários" subtitulo="Maior risco primeiro; até 15 alunos." semPadding>
              {v.alunos_prioritarios.length === 0 ? (
                <Vazio titulo="Nenhum aluno em risco ou atenção" />
              ) : (
                <div className="relative overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead className="text-left text-xs text-tinta-2">
                      <tr className="border-b border-grade">
                        <th className="px-4 py-2 font-medium">Aluno</th>
                        <th className="px-2 py-2 font-medium">Situação</th>
                        <th className="px-2 py-2 text-right font-medium">Média</th>
                        <th className="px-2 py-2 text-right font-medium">Freq.</th>
                        <th className="px-4 py-2 font-medium">Motivos</th>
                      </tr>
                    </thead>
                    <tbody>
                      {v.alunos_prioritarios.map((a) => (
                        <tr key={`${a.turma_id}-${a.aluno_id}`} className="border-b border-grade last:border-0 hover:bg-plano">
                          <td className="px-4 py-2">
                            <Link to={`/alunos/${a.aluno_id}?turma=${a.turma_id}`} className="font-medium text-marca-700 hover:underline">
                              {a.nome}
                            </Link>
                            <p className="text-xs text-tinta-2">{a.turma_nome}</p>
                          </td>
                          <td className="px-2 py-2">
                            <BadgeSemaforo semaforo={a.semaforo} />
                          </td>
                          <td className="px-2 py-2 text-right tabular">{nota(a.media_geral)}</td>
                          <td className="px-2 py-2 text-right tabular">{pct(a.frequencia_geral)}</td>
                          <td className="px-4 py-2 text-xs text-tinta-2">
                            {a.motivos.slice(0, 2).join(" · ")}
                            {a.quedas.length > 0 && (
                              <span className="mt-0.5 flex items-center gap-1 text-critico-texto">
                                <TrendingDown className="size-3.5" aria-hidden /> {a.quedas.length} queda(s) brusca(s)
                              </span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Cartao>
            <Cartao
              className="xl:col-span-2"
              titulo="Quedas bruscas no período"
              subtitulo={`Queda de ${nota(v.parametros.queda_brusca_limiar)} ponto(s) ou mais na nota, ou salto de faltas de ${pct(v.parametros.salto_faltas_pp, 0)}.`}
              semPadding
            >
              {v.quedas.length === 0 ? (
                <Vazio icone={CalendarClock} titulo="Nenhuma queda brusca detectada" />
              ) : (
                <ul className="relative max-h-[420px] divide-y divide-grade overflow-y-auto">
                  {v.quedas.map((q, i) => (
                    <li key={i} className="px-4 py-2.5 text-sm">
                      <Link to={`/alunos/${q.aluno_id}?turma=${q.turma_id}`} className="font-medium text-marca-700 hover:underline">
                        {q.aluno_nome}
                      </Link>
                      <span className="text-tinta-2"> · {q.turma_nome}</span>
                      <p className="flex items-start gap-1.5 text-xs text-tinta">
                        <TrendingDown className="mt-px size-3.5 shrink-0 text-critico" aria-hidden />
                        <span>
                          <strong>{q.disciplina_nome}:</strong> {q.descricao}
                        </span>
                      </p>
                    </li>
                  ))}
                </ul>
              )}
            </Cartao>
          </div>
        </div>
      )}
    </>
  );
}
