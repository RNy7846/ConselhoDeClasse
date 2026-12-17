import { ArrowDownRight, ArrowUpRight, CalendarCheck, CalendarDays, Sigma, Users } from "lucide-react";
import type { ReactNode } from "react";

import type { Parametros } from "../analise/motor";
import { motivoCurto, narrativaTurma } from "../analise/textos";
import { DESCRICAO_GRUPO, GRUPOS, LIMIAR_DIFICULDADE_COLETIVA, LIMIAR_FALTAS_RESTANTES, LIMIAR_VARIACAO, ROTULO_GRUPO, TOM_GRUPO, type AnaliseAluno, type AnaliseTurma } from "../analise/turma";
import { SERIE } from "../lib/cores";
import { nota, pct, variacao } from "../lib/formato";
import { BarraGrupos, CelulaNota, FrequenciaTurmaGrafico, LegendaNotas, MediaTurmaGrafico } from "./graficos";
import { NomeAluno, TabelaRanking, explicacaoRanking } from "./Ranking";
import { BadgeGrupo, Cartao, Etiqueta, IconeSemaforo, Indicador, cx } from "./ui";

/** Faltas que ainda cabem no limite do ano; negativo = limite já ultrapassado. */
function TextoRestantes({ restantes }: { restantes: number }) {
  const passou = restantes < 0;
  return (
    <span className="inline-flex items-center gap-1.5 whitespace-nowrap text-tinta">
      <IconeSemaforo semaforo={restantes <= 0 ? "vermelho" : "amarelo"} className="size-3.5" />
      <span className="tabular">
        {passou ? `passou ${-restantes} ${restantes === -1 ? "falta" : "faltas"} do limite` : restantes === 0 ? "no limite: nenhuma restante" : `${restantes === 1 ? "resta 1 falta" : `restam ${restantes} faltas`}`}
      </span>
    </span>
  );
}

export function RetratoTurma({
  analise: t,
  indiceTurma,
  params,
  impressao = false,
  cabecalho,
}: {
  analise: AnaliseTurma;
  indiceTurma: number;
  params: Parametros;
  impressao?: boolean;
  cabecalho?: ReactNode;
}) {
  // Lida do Mapa de Notas, a turma não tem faltas: as partes de frequência saem da tela.
  const comFrequencia = t.frequenciaGeral !== null;
  const largura = impressao ? (comFrequencia ? 300 : 640) : undefined;
  const nome = (a: AnaliseAluno) => <NomeAluno a={a} t={t} indiceTurma={indiceTurma} impressao={impressao} />;

  return (
    <div className="flex flex-col gap-5">
      {cabecalho}

      <div className={cx("grid grid-cols-2 gap-3", comFrequencia ? "lg:grid-cols-4 print:grid-cols-4" : "lg:grid-cols-3 print:grid-cols-3")}>
        <Indicador rotulo="Estudantes ativos" icone={Users} valor={<span className="tabular">{t.alunos.length}</span>} detalhe={t.inativos.length ? `${t.inativos.length} com outra situação` : undefined} />
        <Indicador rotulo="Média geral" icone={Sigma} valor={<span className="tabular">{nota(t.mediaGeral)}</span>} detalhe={`mínima ${nota(params.mediaMinima)}`} />
        {comFrequencia && (
          <Indicador rotulo="Frequência média" icone={CalendarCheck} valor={<span className="tabular">{pct(t.frequenciaGeral)}</span>} detalhe={`mínima ${pct(params.frequenciaMinima, 0)}`} />
        )}
        <Indicador rotulo="Período mais recente" icone={CalendarDays} valor={t.ultimoPeriodo?.nome ?? "—"} detalhe={t.proximoPeriodo ? `próximo: ${t.proximoPeriodo.nome}` : "todos lançados"} />
      </div>

      <Cartao titulo="Retrato da turma" className="sem-quebra">
        <div className="flex flex-col gap-2 text-[15px] leading-relaxed text-tinta print:text-[12px]">
          {narrativaTurma(t, params).map((p) => (
            <p key={p}>{p}</p>
          ))}
        </div>
      </Cartao>

      <Cartao titulo="Como a turma está" subtitulo="Grupos para planejar o acompanhamento. Dentro de cada grupo, os nomes estão em ordem alfabética; a ordem da pior para a melhor situação está no ranking logo abaixo.">
        <BarraGrupos grupos={t.grupos} semDados={t.semDados.length} />
        <div className="mt-5 grid gap-4 md:grid-cols-3 print:grid-cols-3">
          {GRUPOS.map((g) => (
            <section key={g} aria-labelledby={`grupo-${g}`} className="rounded-lg border border-grade">
              <header className="border-b border-grade px-3 py-2.5">
                <h3 id={`grupo-${g}`} className="flex items-center gap-1.5 text-sm font-semibold text-tinta">
                  <IconeSemaforo semaforo={TOM_GRUPO[g]} className="size-4" />
                  {ROTULO_GRUPO[g]} <span className="tabular font-normal text-tinta-2">({t.grupos[g].length})</span>
                </h3>
                <p className="mt-0.5 text-xs text-tinta-2">{DESCRICAO_GRUPO[g]}</p>
              </header>
              {t.grupos[g].length ? (
                <ul className={cx("divide-y divide-grade text-sm", !impressao && "max-h-96 overflow-y-auto")}>
                  {t.grupos[g].map((a) => (
                    <li key={a.aluno.matricula} className="px-3 py-2">
                      {nome(a)}
                      <p className="text-xs text-tinta-2">{motivoCurto(a, params)}</p>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="px-3 py-3 text-sm text-tinta-2">Ninguém neste grupo.</p>
              )}
            </section>
          ))}
        </div>
      </Cartao>

      <Cartao titulo="Ranking: da pior para a melhor situação" subtitulo={explicacaoRanking()} semPadding>
        <TabelaRanking
          itens={t.ranking.map((a) => ({ a, t, indiceTurma }))}
          params={params}
          impressao={impressao}
          legenda={`Estudantes de ${t.turma.nome}, da pior para a melhor situação`}
        />
      </Cartao>

      <Cartao
        titulo="Disciplinas com mais dificuldade"
        subtitulo={`Percentual de estudantes com média abaixo de ${nota(params.mediaMinima)}. A partir de ${LIMIAR_DIFICULDADE_COLETIVA}%, é dificuldade coletiva.`}
        semPadding
      >
        <div className="relative overflow-x-auto">
          <table className={cx("w-full text-sm print:min-w-0", comFrequencia ? "min-w-[640px]" : "min-w-[520px]")}>
            <caption className="sr-only">Disciplinas da turma, da maior para a menor dificuldade</caption>
            <thead>
              <tr className="border-b border-grade text-left text-xs text-tinta-2">
                <th scope="col" className="px-4 py-2 font-medium">Disciplina</th>
                <th scope="col" className="px-4 py-2 font-medium">Abaixo da média</th>
                <th scope="col" className="px-3 py-2 text-center font-medium">Média da turma</th>
                {comFrequencia && <th scope="col" className="px-3 py-2 text-center font-medium">Frequência média</th>}
              </tr>
            </thead>
            <tbody>
              {t.disciplinas.map((d) => (
                <tr key={d.disciplina.codigo} className="border-b border-grade last:border-0">
                  <th scope="row" className="px-4 py-2 text-left font-medium text-tinta">
                    {d.nome}
                    {d.dificuldadeColetiva && (
                      <Etiqueta tom="critico" className="ml-2">
                        <IconeSemaforo semaforo="vermelho" className="size-3" /> Dificuldade coletiva
                      </Etiqueta>
                    )}
                    {d.disciplina.professor && <span className="block text-xs font-normal text-tinta-2">{d.disciplina.professor}</span>}
                  </th>
                  <td className="px-4 py-2">
                    <div className="flex items-center gap-2">
                      <div className="h-3 w-40 shrink-0 overflow-hidden rounded-r bg-grade" aria-hidden title="Escala de 0% a 100%">
                        <div className="h-full rounded-r" style={{ width: `${Math.min(100, d.celula.percentualAbaixo ?? 0)}%`, backgroundColor: SERIE.principal, minWidth: d.celula.abaixoMedia ? 2 : 0 }} />
                      </div>
                      <span className="tabular whitespace-nowrap text-tinta">
                        {pct(d.celula.percentualAbaixo, 0)} <span className="text-tinta-2">({d.celula.abaixoMedia} de {d.celula.alunosAvaliados})</span>
                      </span>
                    </div>
                  </td>
                  <td className="tabular px-3 py-2 text-center">{nota(d.celula.media)}</td>
                  {comFrequencia && <td className="tabular px-3 py-2 text-center">{pct(d.celula.frequenciaMedia)}</td>}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Cartao>

      <div className={cx("grid gap-5", comFrequencia && "md:grid-cols-2 print:grid-cols-2")}>
        <Cartao titulo="Média da turma por período" className="sem-quebra">
          <MediaTurmaGrafico evolucao={t.evolucao} params={params} largura={largura} />
        </Cartao>
        {comFrequencia && (
          <Cartao titulo="Frequência média por período" className="sem-quebra">
            <FrequenciaTurmaGrafico evolucao={t.evolucao} params={params} largura={largura} />
          </Cartao>
        )}
      </div>

      {t.ultimoPeriodo && t.periodoAnterior && (
        <Cartao
          titulo="Quem mudou no último período"
          subtitulo={`Variação de ${nota(LIMIAR_VARIACAO)} ponto ou mais na média geral, do ${t.periodoAnterior.nome.toLowerCase()} para o ${t.ultimoPeriodo.nome.toLowerCase()}.`}
        >
          <div className="grid gap-5 md:grid-cols-2 print:grid-cols-2">
            {(
              [
                ["Caíram", t.cairam, ArrowDownRight, "text-critico-texto"],
                ["Melhoraram", t.melhoraram, ArrowUpRight, "text-bom-texto"],
              ] as const
            ).map(([titulo, lista, Icone, cor]) => (
              <section key={titulo} aria-label={titulo}>
                <h3 className="mb-2 flex items-center gap-1.5 text-sm font-semibold text-tinta">
                  <Icone className={cx("size-4", cor)} aria-hidden /> {titulo} <span className="font-normal text-tinta-2">({lista.length})</span>
                </h3>
                {lista.length ? (
                  <ul className="divide-y divide-grade text-sm">
                    {lista.map((a) => (
                      <li key={a.aluno.matricula} className="flex items-center justify-between gap-3 py-1.5">
                        {nome(a)}
                        <span className="tabular whitespace-nowrap text-tinta">
                          {variacao(a.variacaoRecente)} <span className="text-xs text-tinta-2">{Math.abs(a.variacaoRecente ?? 0) < 2 ? "ponto" : "pontos"}</span>
                        </span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-sm text-tinta-2">Ninguém.</p>
                )}
              </section>
            ))}
          </div>
        </Cartao>
      )}

      {comFrequencia && (
        <Cartao titulo="Frequência" subtitulo={`Frequência geral de cada estudante (mínima ${pct(params.frequenciaMinima, 0)}, alerta ${pct(params.frequenciaAlerta, 0)}).`}>
          <div className="grid gap-5 md:grid-cols-2 print:grid-cols-2">
            <section aria-label="Frequência geral abaixo da mínima ou perto do limite">
              <h3 className="mb-2 text-sm font-semibold text-tinta">Abaixo da mínima ou perto do limite</h3>
              {t.frequencia.abaixo.length + t.frequencia.alerta.length ? (
                <ul className="divide-y divide-grade text-sm">
                  {[...t.frequencia.abaixo, ...t.frequencia.alerta].map((a) => {
                    const abaixo = t.frequencia.abaixo.includes(a);
                    return (
                      <li key={a.aluno.matricula} className="flex items-center justify-between gap-3 py-1.5">
                        {nome(a)}
                        <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
                          <IconeSemaforo semaforo={abaixo ? "vermelho" : "amarelo"} className="size-3.5" />
                          <span className="tabular">{pct(a.resumo.frequenciaGeral)}</span>
                          <span className="text-xs text-tinta-2">{abaixo ? "abaixo da mínima" : "perto do limite"}</span>
                        </span>
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <p className="text-sm text-tinta-2">Ninguém. {t.frequencia.adequada.length} estudantes com frequência adequada.</p>
              )}
            </section>
            <section aria-label="Perto do limite de faltas do ano">
              <h3 className="mb-2 text-sm font-semibold text-tinta">Limite de faltas do ano: passou ou faltam até {LIMIAR_FALTAS_RESTANTES}</h3>
              {t.pertoDoLimite.length ? (
                <ul className={cx("divide-y divide-grade text-sm", !impressao && "max-h-80 overflow-y-auto")}>
                  {t.pertoDoLimite.map(({ analise: a, disciplina: d }) => (
                    <li key={`${a.aluno.matricula}-${d.disciplina.codigo}`} className="flex items-center justify-between gap-3 py-1.5">
                      <span>
                        {nome(a)} <span className="text-xs text-tinta-2">· {d.nome}</span>
                      </span>
                      <TextoRestantes restantes={d.resumo.faltasRestantes ?? 0} />
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-tinta-2">Ninguém perto do limite.</p>
              )}
            </section>
          </div>
        </Cartao>
      )}

      <Cartao titulo="Quadro da turma" subtitulo="Média de cada estudante em cada disciplina, em ordem alfabética." semPadding className={impressao ? "quebra-antes" : undefined}>
        <div className="relative overflow-x-auto">
          <table className="w-full border-collapse text-sm print:text-[10px]">
            <caption className="sr-only">Médias por estudante e disciplina</caption>
            <thead>
              <tr className="border-b border-grade text-left text-xs text-tinta-2">
                <th scope="col" className="sticky left-0 bg-superficie px-3 py-2 font-medium">Estudante</th>
                <th scope="col" className="px-2 py-2 font-medium">Situação</th>
                <th scope="col" className="px-2 py-2 text-center font-medium">Média</th>
                {comFrequencia && <th scope="col" className="px-2 py-2 text-center font-medium">Freq.</th>}
                {t.disciplinas.map((d) => (
                  <th key={d.disciplina.codigo} scope="col" className="px-2 py-2 text-center font-medium" title={d.nome}>
                    {d.disciplina.codigo}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {t.alunos.map((a) => (
                <tr key={a.aluno.matricula} className="border-b border-grade last:border-0">
                  <th scope="row" className="sticky left-0 whitespace-nowrap bg-superficie px-3 py-1.5 text-left font-normal">
                    {nome(a)}
                  </th>
                  <td className="px-2 py-1.5">
                    <BadgeGrupo grupo={a.grupo} />
                  </td>
                  <CelulaNota valor={a.resumo.mediaGeral} params={params} forte />
                  {comFrequencia && <td className="tabular px-2 py-1.5 text-center">{pct(a.resumo.frequenciaGeral, 0)}</td>}
                  {t.disciplinas.map((d) => {
                    const dd = a.disciplinas.find((x) => x.disciplina.codigo === d.disciplina.codigo);
                    return <CelulaNota key={d.disciplina.codigo} valor={dd?.resumo.media ?? null} params={params} titulo={`${a.nome} — ${d.nome}`} />;
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="flex flex-col gap-1 border-t border-grade px-4 py-2.5">
          <LegendaNotas params={params} />
          <p className="text-xs text-tinta-2">Siglas: {t.disciplinas.map((d) => `${d.disciplina.codigo} = ${d.nome}`).join(" · ")}</p>
        </div>
      </Cartao>

      {(t.inativos.length > 0 || t.turma.avisos.length > 0) && (
        <Cartao titulo="Observações">
          {t.turma.avisos.length > 0 && (
            <ul className="mb-3 list-disc space-y-1 pl-5 text-sm text-tinta">
              {t.turma.avisos.map((av) => (
                <li key={av}>{av}</li>
              ))}
            </ul>
          )}
          {t.inativos.length > 0 && (
            <p className="text-sm text-tinta-2">
              Fora da análise (matrícula não ativa): {t.inativos.map((a) => `${a.nomeSocial || a.nome} (${a.situacao.toLowerCase()})`).join(", ")}.
            </p>
          )}
        </Cartao>
      )}
    </div>
  );
}
