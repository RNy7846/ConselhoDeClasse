import { ArrowLeft, ChevronDown, ChevronRight, ClipboardList, Mail, TrendingDown } from "lucide-react";
import { Fragment, useEffect, useState } from "react";
import { Link, useParams, useSearchParams } from "react-router";

import { exportacoes, painel } from "../api/endpoints";
import { useAplicacao } from "../app/Contexto";
import { useSessao } from "../auth/Sessao";
import { ModalConvocacao } from "../components/Convocacao";
import { ICONE_PDF, useExportar } from "../components/Exportar";
import { EvolucaoAluno } from "../components/graficos";
import { Simulador } from "../components/Simulador";
import {
  BadgeSemaforo,
  Botao,
  CabecalhoPagina,
  CaixaErro,
  Carregando,
  Cartao,
  Etiqueta,
  IconeSemaforo,
  Indicador,
  Selecao,
  Vazio,
  cx,
} from "../components/ui";
import {
  data,
  nota,
  pct,
  ROTULO_EFICACIA,
  ROTULO_QUADRANTE,
  ROTULO_SITUACAO,
  ROTULO_STATUS_ENC,
  ROTULO_TIPO_ENC,
} from "../lib/formato";
import { useRecurso } from "../lib/useRecurso";

export function Aluno() {
  const { alunoId } = useParams();
  const id = Number(alunoId);
  const [busca] = useSearchParams();
  const turmaParam = Number(busca.get("turma")) || undefined;
  const { ano, versaoDados } = useAplicacao();
  const [aberta, setAberta] = useState<number | null>(null);
  const [simulada, setSimulada] = useState<number | null>(null);
  const [convocando, setConvocando] = useState(false);
  const { tem } = useSessao();
  const { exportando, exportar } = useExportar();

  const ficha = useRecurso(
    (s) => painel.aluno(id, turmaParam, turmaParam ? undefined : (ano ?? undefined), { sinal: s }),
    [id, turmaParam, ano, versaoDados],
    Number.isInteger(id) && id > 0,
  );
  const f = ficha.dados;

  useEffect(() => {
    if (!f) return;
    // Simulador começa na disciplina mais crítica (pior semáforo, depois menor média).
    const pior = [...f.disciplinas].sort((a, b) => {
      const g = { vermelho: 3, amarelo: 2, verde: 1, sem_dados: 0 } as const;
      return g[b.resumo.semaforo] - g[a.resumo.semaforo] || (a.resumo.media ?? 99) - (b.resumo.media ?? 99);
    })[0];
    setSimulada((atual) => (atual && f.disciplinas.some((d) => d.disciplina_id === atual) ? atual : (pior?.disciplina_id ?? null)));
  }, [f]);

  if (ficha.erro) {
    return (
      <>
        <CabecalhoPagina titulo="Ficha do aluno" voltar={<Link to="/" className="text-marca-700 hover:underline">← Visão geral</Link>} />
        <CaixaErro erro={ficha.erro} aoTentar={ficha.recarregar} />
      </>
    );
  }
  if (!f) return <Carregando />;

  const r = f.resumo;
  const disciplinaSimulada = f.disciplinas.find((d) => d.disciplina_id === simulada);

  return (
    <>
      <CabecalhoPagina
        voltar={
          <Link to={`/turmas/${f.turma.id}`} className="inline-flex items-center gap-1 text-marca-700 hover:underline">
            <ArrowLeft className="size-3.5" aria-hidden /> {f.turma.nome}
          </Link>
        }
        titulo={
          <span className="flex flex-wrap items-center gap-3">
            {f.aluno.nome}
            <BadgeSemaforo semaforo={r.semaforo} className="text-sm" />
          </span>
        }
        subtitulo={
          <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span>Matrícula {f.aluno.matricula_sige}</span>
            {f.numero_chamada !== null && <span>Nº {f.numero_chamada}</span>}
            {f.aluno.nome_social && <span>Nome civil: {f.aluno.nome_civil}</span>}
            {f.aluno.responsavel_nome && <span>Responsável: {f.aluno.responsavel_nome}</span>}
            {f.situacao !== "ativa" && <Etiqueta tom="alerta">Matrícula {ROTULO_SITUACAO[f.situacao].toLowerCase()}</Etiqueta>}
          </span>
        }
        acoes={
          <>
            <Botao
              icone={ICONE_PDF}
              carregando={exportando === "ficha"}
              title="Download registrado na auditoria (LGPD)"
              onClick={() => void exportar("ficha", () => exportacoes.fichaAluno(f.aluno.id, f.turma.id))}
            >
              Ficha em PDF
            </Botao>
            {tem("gestao", "coordenacao") && (
              <Botao
                icone={Mail}
                disabled={f.situacao !== "ativa"}
                title={f.situacao !== "ativa" ? "Matrícula inativa nesta turma" : undefined}
                onClick={() => setConvocando(true)}
              >
                Convocar responsáveis
              </Botao>
            )}
          </>
        }
      />
      {convocando && <ModalConvocacao ficha={f} aoFechar={() => setConvocando(false)} />}
      {f.outras_turmas.length > 1 && (
        <p className="-mt-3 mb-4 flex flex-wrap gap-2 text-xs text-tinta-2">
          Outras turmas no ano:
          {f.outras_turmas
            .filter((t) => t.turma_id !== f.turma.id)
            .map((t) => (
              <Link key={t.turma_id} to={`/alunos/${f.aluno.id}?turma=${t.turma_id}`} className="text-marca-700 hover:underline">
                {t.nome} ({ROTULO_SITUACAO[t.situacao].toLowerCase()})
              </Link>
            ))}
        </p>
      )}

      <div className={cx("grid grid-cols-2 gap-3 md:grid-cols-4", ficha.carregando && "opacity-60")}>
        <Indicador rotulo="Média geral" valor={nota(r.media_geral)} detalhe={`Mínima ${nota(f.parametros.media_minima)}`} />
        <Indicador rotulo="Frequência geral" valor={pct(r.frequencia_geral)} detalhe={`Mínima ${pct(f.parametros.frequencia_minima, 0)}`} />
        <Indicador
          rotulo="Disciplinas em risco"
          valor={r.disciplinas_vermelho}
          tom="vermelho"
          detalhe={`${r.disciplinas_amarelo} em atenção · ${r.disciplinas_risco_falta} com risco por faltas`}
        />
        <Indicador rotulo="Quadrante" valor={<span className="text-base">{r.quadrante ? ROTULO_QUADRANTE[r.quadrante] : "—"}</span>} />
      </div>

      <div className="mt-5 grid gap-5 xl:grid-cols-5">
        <Cartao className="xl:col-span-3" titulo="Evolução por período" subtitulo="Média das notas efetivas (com recuperação) em todas as disciplinas.">
          {f.evolucao.length === 0 ? <Vazio titulo="Ainda não há notas lançadas" /> : <EvolucaoAluno evolucao={f.evolucao} parametros={f.parametros} />}
        </Cartao>
        <Cartao className="xl:col-span-2" titulo="Pontos de atenção">
          {r.motivos.length === 0 && f.quedas.length === 0 ? (
            <p className="text-sm text-tinta-2">Nenhum ponto de atenção no momento.</p>
          ) : (
            <ul className="space-y-2 text-sm">
              {r.motivos.map((m) => (
                <li key={m} className="flex items-start gap-2">
                  <IconeSemaforo semaforo={m.includes("reprovação") || m.includes("abaixo da mínima") ? "vermelho" : "amarelo"} className="mt-0.5 size-4 shrink-0" />
                  {m}
                </li>
              ))}
              {f.quedas.map((q, i) => (
                <li key={`q${i}`} className="flex items-start gap-2">
                  <TrendingDown className="mt-0.5 size-4 shrink-0 text-critico" aria-hidden />
                  <span>
                    <strong>{q.disciplina_nome}:</strong> {q.descricao}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Cartao>
      </div>

      <Cartao className="mt-5" titulo="Disciplinas" subtitulo="Clique em uma linha para ver os lançamentos por período." semPadding>
        <div className="relative overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-left text-xs text-tinta-2">
              <tr className="border-b border-grade">
                <th className="w-8 px-2 py-2" aria-label="Expandir" />
                <th className="px-2 py-2 font-medium">Disciplina</th>
                <th className="px-2 py-2 font-medium">Situação</th>
                <th className="px-2 py-2 text-right font-medium">Média</th>
                <th className="px-2 py-2 text-right font-medium">Freq.</th>
                <th className="px-2 py-2 text-right font-medium">Faltas</th>
                <th className="px-2 py-2 text-right font-medium" title="Faltas que ainda podem ocorrer sem ultrapassar o limite anual">
                  Faltas restantes
                </th>
                <th className="px-4 py-2 font-medium">Motivos</th>
              </tr>
            </thead>
            <tbody>
              {f.disciplinas.map((d) => {
                const expandida = aberta === d.disciplina_id;
                return (
                  <Fragment key={d.disciplina_id}>
                    <tr
                      className="cursor-pointer border-b border-grade hover:bg-plano"
                      onClick={() => setAberta(expandida ? null : d.disciplina_id)}
                      aria-expanded={expandida}
                    >
                      <td className="px-2 py-2 text-tinta-2">
                        {expandida ? <ChevronDown className="size-4" aria-hidden /> : <ChevronRight className="size-4" aria-hidden />}
                      </td>
                      <td className="px-2 py-2">
                        <p className="font-medium">{d.nome}</p>
                        {d.professor_nome && <p className="text-xs text-tinta-2">{d.professor_nome}</p>}
                      </td>
                      <td className="px-2 py-2">
                        <BadgeSemaforo semaforo={d.resumo.semaforo} />
                      </td>
                      <td className="px-2 py-2 text-right font-medium tabular">{nota(d.resumo.media)}</td>
                      <td className="px-2 py-2 text-right tabular">{pct(d.resumo.frequencia)}</td>
                      <td className="px-2 py-2 text-right tabular">
                        {d.resumo.faltas}
                        {d.resumo.limite_faltas !== null && <span className="text-tinta-2"> / {d.resumo.limite_faltas}</span>}
                      </td>
                      <td
                        className={cx(
                          "px-2 py-2 text-right tabular",
                          d.resumo.faltas_restantes !== null && d.resumo.faltas_restantes < 0 && "font-semibold text-critico-texto",
                        )}
                      >
                        {d.resumo.faltas_restantes ?? "—"}
                      </td>
                      <td className="px-4 py-2 text-xs text-tinta-2">{d.resumo.motivos.join(" · ") || "—"}</td>
                    </tr>
                    {expandida && (
                      <tr className="border-b border-grade bg-plano/60">
                        <td />
                        <td colSpan={7} className="px-2 py-3">
                          <table className="w-full max-w-3xl text-xs">
                            <thead className="text-left text-tinta-2">
                              <tr>
                                <th className="py-1 pr-3 font-medium">Período</th>
                                <th className="py-1 pr-3 text-right font-medium">Nota</th>
                                <th className="py-1 pr-3 text-right font-medium">Recuperação</th>
                                <th className="py-1 pr-3 text-right font-medium">Efetiva</th>
                                <th className="py-1 pr-3 text-right font-medium">Média da turma</th>
                                <th className="py-1 pr-3 text-right font-medium">Faltas</th>
                                <th className="py-1 pr-3 text-right font-medium">Aulas dadas</th>
                                <th className="py-1 text-right font-medium">Frequência</th>
                              </tr>
                            </thead>
                            <tbody>
                              {d.lancamentos.map((l) => (
                                <tr key={l.periodo} className="border-t border-grade">
                                  <td className="py-1 pr-3">{l.periodo_nome}</td>
                                  <td className="py-1 pr-3 text-right tabular">{l.nota === null ? <Etiqueta>pendente</Etiqueta> : nota(l.nota)}</td>
                                  <td className="py-1 pr-3 text-right tabular">{nota(l.nota_recuperacao)}</td>
                                  <td className="py-1 pr-3 text-right font-semibold tabular">{nota(l.nota_efetiva)}</td>
                                  <td className="py-1 pr-3 text-right tabular text-tinta-2">{nota(l.media_turma)}</td>
                                  <td className="py-1 pr-3 text-right tabular">{l.faltas}</td>
                                  <td className="py-1 pr-3 text-right tabular">{l.aulas_dadas ?? "—"}</td>
                                  <td className="py-1 text-right tabular">{pct(l.frequencia)}</td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                          {d.quedas.length > 0 && (
                            <ul className="mt-2 space-y-0.5 text-xs text-critico-texto">
                              {d.quedas.map((q, i) => (
                                <li key={i} className="flex items-center gap-1">
                                  <TrendingDown className="size-3.5" aria-hidden /> {q.descricao}
                                </li>
                              ))}
                            </ul>
                          )}
                          <button
                            type="button"
                            className="mt-2 text-xs font-medium text-marca-700 hover:underline"
                            onClick={(e) => {
                              e.stopPropagation();
                              setSimulada(d.disciplina_id);
                              document.getElementById("simulador")?.scrollIntoView({ behavior: "smooth" });
                            }}
                          >
                            Simular esta disciplina →
                          </button>
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      </Cartao>

      <div id="simulador" className="mt-5 scroll-mt-20">
        <Cartao
          titulo="Quanto falta para passar?"
          subtitulo="Nota mínima necessária nos períodos restantes e na prova final."
          acoes={
            <Selecao
              className="h-9 w-56"
              aria-label="Disciplina simulada"
              value={simulada ?? ""}
              onChange={(e) => setSimulada(Number(e.target.value))}
            >
              {f.disciplinas.map((d) => (
                <option key={d.disciplina_id} value={d.disciplina_id}>
                  {d.nome}
                </option>
              ))}
            </Selecao>
          }
        >
          {disciplinaSimulada ? (
            <Simulador disciplina={disciplinaSimulada} alunoId={f.aluno.id} turmaId={f.turma.id} parametros={f.parametros} />
          ) : (
            <p className="text-sm text-tinta-2">Selecione uma disciplina.</p>
          )}
        </Cartao>
      </div>

      <Cartao className="mt-5" titulo="Encaminhamentos dos conselhos" semPadding>
        {f.encaminhamentos.length === 0 ? (
          <Vazio icone={ClipboardList} titulo="Nenhum encaminhamento registrado" />
        ) : (
          <ul className="divide-y divide-grade">
            {f.encaminhamentos.map((e) => (
              <li key={e.id} className="flex flex-wrap items-start gap-x-4 gap-y-1 px-4 py-3 text-sm">
                <div className="min-w-0 flex-1">
                  <p className="font-medium">{ROTULO_TIPO_ENC[e.tipo]}</p>
                  <p className="text-tinta-2">{e.descricao}</p>
                  <p className="mt-0.5 text-xs text-tinta-2">
                    Conselho {e.turma_nome} · {e.periodo_nome}
                    {e.responsavel_nome && ` · Responsável: ${e.responsavel_nome}`}
                    {e.prazo && ` · Prazo ${data(e.prazo)}`}
                  </p>
                </div>
                <div className="flex gap-2">
                  <Etiqueta tom={e.status === "concluido" ? "bom" : e.status === "cancelado" ? "neutro" : "marca"}>{ROTULO_STATUS_ENC[e.status]}</Etiqueta>
                  {e.eficacia !== "nao_avaliado" && (
                    <Etiqueta tom={e.eficacia === "efetivo" ? "bom" : e.eficacia === "nao_efetivo" ? "critico" : "alerta"}>
                      {ROTULO_EFICACIA[e.eficacia]}
                    </Etiqueta>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </Cartao>
    </>
  );
}
