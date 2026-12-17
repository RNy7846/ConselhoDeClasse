import { AlertTriangle, CalendarCheck, Lightbulb, Sigma, Star } from "lucide-react";
import type { ReactNode } from "react";

import { efetiva, type Parametros } from "../analise/motor";
import { narrativaAluno, pontosAtencao, pontosFortes, sugestoes } from "../analise/textos";
import type { AnaliseAluno, AnaliseTurma, DisciplinaDoAluno } from "../analise/turma";
import { nota, pct } from "../lib/formato";
import { BarraFaltas, CelulaNota, EvolucaoAluno, LegendaNotas } from "./graficos";
import { BadgeGrupo, BadgeSemaforo, Cartao, Etiqueta, Indicador, cx } from "./ui";

function Lista({ titulo, icone: Icone, cor, itens, vazio }: { titulo: string; icone: typeof Star; cor: string; itens: string[]; vazio: string }) {
  return (
    <section className="rounded-xl border border-borda bg-superficie p-4 shadow-xs print:shadow-none">
      <h3 className="mb-2 flex items-center gap-2 text-sm font-semibold text-tinta">
        <Icone className="size-4" style={{ color: cor }} aria-hidden /> {titulo}
      </h3>
      {itens.length ? (
        <ul className="list-disc space-y-1 pl-5 text-sm text-tinta">
          {itens.map((t) => (
            <li key={t}>{t}</li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-tinta-2">{vazio}</p>
      )}
    </section>
  );
}

function textoMeta(d: DisciplinaDoAluno): ReactNode {
  const s = d.simulacao;
  switch (s.situacao) {
    case "possivel":
      return (
        <>
          pelo menos <strong className="tabular">{nota(s.notaNecessariaRestantes)}</strong>
        </>
      );
    case "aprovado":
      return "média do ano já garantida";
    case "depende_da_final":
      return `depende da prova final${s.notaNecessariaFinal !== null ? ` (mín. ${nota(s.notaNecessariaFinal)})` : ""}`;
    case "reprovado":
      return "não alcança mais a média";
  }
}

export function RelatorioAluno({
  analise: a,
  turma: t,
  params,
  impressao = false,
  cabecalho,
}: {
  analise: AnaliseAluno;
  turma: AnaliseTurma;
  params: Parametros;
  impressao?: boolean;
  cabecalho?: ReactNode;
}) {
  const r = a.resumo;
  const periodos = t.periodos;
  const abaixo = a.disciplinas.filter((d) => d.resumo.media !== null && d.resumo.media < params.mediaMinima - 1e-9).length;
  const comMedia = a.disciplinas.filter((d) => d.resumo.media !== null).length;
  const metas = a.disciplinas.filter(
    (d) => d.resumo.media !== null && d.resumo.media < params.mediaMinima + params.margemLimitrofe - 1e-9 && d.simulacao.periodosRestantes.length > 0,
  );
  const comFrequencia = t.frequenciaGeral !== null; // lida do Mapa de Notas, a turma não tem faltas
  const restantes = t.periodos.filter((p) => metas[0]?.simulacao.periodosRestantes.includes(p.ordem));

  return (
    <article className="flex flex-col gap-5" aria-label={`Relatório de ${a.nome}`}>
      {cabecalho}

      <Cartao titulo="Como se saiu" className="sem-quebra">
        <div className="flex flex-col gap-2 text-[15px] leading-relaxed text-tinta print:text-[12px]">
          {narrativaAluno(a, t, params).map((p) => (
            <p key={p}>{p}</p>
          ))}
        </div>
      </Cartao>

      <div className={cx("grid grid-cols-2 gap-3", comFrequencia ? "lg:grid-cols-4 print:grid-cols-4" : "lg:grid-cols-3 print:grid-cols-3")}>
        <Indicador rotulo="Média geral" icone={Sigma} valor={<span className="tabular">{nota(r.mediaGeral)}</span>} detalhe={`Turma: ${nota(t.mediaGeral)} · mínima ${nota(params.mediaMinima)}`} />
        {comFrequencia && (
          <Indicador
            rotulo="Frequência geral"
            icone={CalendarCheck}
            valor={<span className="tabular">{pct(r.frequenciaGeral)}</span>}
            detalhe={`Turma: ${pct(t.frequenciaGeral)} · mínima ${pct(params.frequenciaMinima, 0)}`}
          />
        )}
        <Indicador rotulo="Disciplinas abaixo da média" icone={AlertTriangle} valor={<span className="tabular">{abaixo}</span>} detalhe={`de ${comMedia} com nota`} />
        <div className="rounded-xl border border-borda bg-superficie px-4 py-3.5 shadow-xs print:shadow-none">
          <div className="text-sm text-tinta-2">Situação</div>
          <div className="mt-2">
            <BadgeGrupo grupo={a.grupo} />
          </div>
        </div>
      </div>

      <Cartao
        titulo="Boletim"
        subtitulo={comFrequencia ? "Nota de cada período (R = recuperação aplicada), média, frequência e faltas no ano." : "Nota de cada período (R = recuperação aplicada) e média."}
        semPadding
      >
        <div className="relative overflow-x-auto">
          <table className={cx("w-full border-collapse text-sm print:min-w-0 print:text-[11px]", comFrequencia ? "min-w-[720px]" : "min-w-[560px]")}>
            <caption className="sr-only">Boletim de {a.nome}</caption>
            <thead>
              <tr className="border-b border-grade text-left text-xs text-tinta-2">
                <th scope="col" className="px-3 py-2 font-medium">
                  Disciplina
                </th>
                {periodos.map((p) => (
                  <th key={p.ordem} scope="col" className="px-2 py-2 text-center font-medium">
                    {/^\d+\s*[ºª°]/.exec(p.nome)?.[0] ?? p.nome}
                  </th>
                ))}
                <th scope="col" className="px-2 py-2 text-center font-medium">
                  Média
                </th>
                <th scope="col" className="px-2 py-2 text-center font-medium">
                  Turma
                </th>
                {comFrequencia && (
                  <>
                    <th scope="col" className="px-2 py-2 text-center font-medium">
                      Frequência
                    </th>
                    <th scope="col" className="px-3 py-2 font-medium">
                      Faltas no ano
                    </th>
                  </>
                )}
                <th scope="col" className="px-3 py-2 font-medium">
                  Situação
                </th>
              </tr>
            </thead>
            <tbody>
              {a.disciplinas.map((d) => (
                <tr key={d.disciplina.codigo} className="border-b border-grade last:border-0">
                  <th scope="row" className="px-3 py-1.5 text-left font-medium text-tinta">
                    {d.nome}
                  </th>
                  {periodos.map((p) => {
                    const lc = d.lancamentos.find((x) => x.periodo === p.ordem);
                    const valor = lc ? efetiva(lc) : null;
                    const usouRec = lc !== undefined && lc.recuperacao !== null && valor === lc.recuperacao && lc.recuperacao !== lc.nota;
                    return (
                      <CelulaNota
                        key={p.ordem}
                        valor={valor}
                        params={params}
                        marcador={usouRec ? "R" : undefined}
                        titulo={usouRec ? `Nota ${nota(lc?.nota)}; recuperação ${nota(lc?.recuperacao)}` : undefined}
                      />
                    );
                  })}
                  <CelulaNota valor={d.resumo.media} params={params} forte />
                  <td className="tabular px-2 py-1.5 text-center text-tinta-2">{nota(d.mediaTurma)}</td>
                  {comFrequencia && (
                    <>
                      <td className="tabular px-2 py-1.5 text-center">{pct(d.resumo.frequencia)}</td>
                      <td className="px-3 py-1.5">
                        <BarraFaltas faltas={d.resumo.faltas} limite={d.resumo.limiteFaltas} restantes={d.resumo.faltasRestantes} />
                      </td>
                    </>
                  )}
                  <td className="px-3 py-1.5">
                    <BadgeSemaforo semaforo={d.resumo.semaforo} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="border-t border-grade px-4 py-2.5">
          <LegendaNotas params={params} />
        </div>
      </Cartao>

      <div className={cx("grid gap-5", impressao ? "grid-cols-1" : "lg:grid-cols-[1.4fr_1fr]")}>
        <Cartao titulo="Evolução comparada com a turma" className="sem-quebra">
          <EvolucaoAluno evolucao={a.evolucao} params={params} largura={impressao ? 640 : undefined} />
        </Cartao>
        <Cartao
          titulo={restantes.length === 1 && restantes[0] ? `Quanto precisa no ${restantes[0].nome.toLowerCase()}` : "Quanto precisa nos próximos períodos"}
          subtitulo={`Nota mínima em cada período que falta para fechar o ano com média ${nota(params.mediaMinima)}.`}
          className="sem-quebra"
        >
          {metas.length ? (
            <ul className="flex flex-col gap-2 text-sm">
              {metas.map((d) => (
                <li key={d.disciplina.codigo} className="flex flex-wrap items-baseline justify-between gap-2 border-b border-grade pb-2 last:border-0">
                  <span className="font-medium text-tinta">
                    {d.nome} <span className="tabular font-normal text-tinta-2">(média {nota(d.resumo.media)})</span>
                  </span>
                  <span className="text-tinta">{textoMeta(d)}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-tinta-2">
              {t.proximoPeriodo ? "Nenhuma disciplina abaixo da média ou no limite." : "Todos os períodos já têm nota."}
            </p>
          )}
        </Cartao>
      </div>

      <div className="grid gap-4 md:grid-cols-3 print:grid-cols-3">
        <Lista titulo="Pontos fortes" icone={Star} cor="#0aac23" itens={pontosFortes(a, t, params)} vazio="Ainda sem destaques." />
        <Lista titulo="Pontos de atenção" icone={AlertTriangle} cor="#e8a10c" itens={pontosAtencao(a, t, params)} vazio="Nada que preocupe agora." />
        <Lista titulo="Sugestões" icone={Lightbulb} cor="#2370cd" itens={sugestoes(a, t, params)} vazio="Manter o acompanhamento regular." />
      </div>

      {a.aluno.nomeSocial && (
        <p className="text-xs text-tinta-2">
          <Etiqueta>Nome social</Etiqueta> Este relatório usa o nome social do estudante.
        </p>
      )}
    </article>
  );
}
