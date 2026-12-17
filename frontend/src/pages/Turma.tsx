import {
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  ArrowUpDown,
  OctagonAlert,
  Presentation,
  Search,
  TrendingDown,
  TriangleAlert,
  UserX,
} from "lucide-react";
import { useMemo, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router";

import { exportacoes, painel } from "../api/endpoints";
import type { AlunoLinha, Recorte, Semaforo } from "../api/tipos";
import { useAplicacao } from "../app/Contexto";
import { ICONE_PDF, ICONE_PLANILHA, MenuExportar } from "../components/Exportar";
import { BarraFiltros, FiltroPeriodo, FiltroRotulo } from "../components/Filtros";
import { DispersaoQuadrantes, LegendaSemaforo, RankingDisciplinas } from "../components/graficos";
import {
  Abas,
  BadgeSemaforo,
  CabecalhoPagina,
  CaixaErro,
  Carregando,
  Cartao,
  Entrada,
  Etiqueta,
  IconeSemaforo,
  Indicador,
  LinkBotao,
  Selecao,
  Vazio,
  cx,
} from "../components/ui";
import { GRAVIDADE, STATUS } from "../lib/cores";
import { comparar, nota, pct, ROTULO_SEMAFORO, ROTULO_SITUACAO } from "../lib/formato";
import { useRecurso } from "../lib/useRecurso";

type Coluna = "chamada" | "nome" | "semaforo" | "media" | "frequencia" | "vermelhas" | "quedas" | `disc:${number}`;
type Visao = "tabela" | "dispersao" | "disciplinas" | "quedas";

function valorOrdenacao(a: AlunoLinha, coluna: Coluna): string | number | null {
  switch (coluna) {
    case "chamada":
      return a.numero_chamada;
    case "nome":
      return a.nome;
    case "semaforo":
      return GRAVIDADE[a.resumo.semaforo];
    case "media":
      return a.resumo.media_geral;
    case "frequencia":
      return a.resumo.frequencia_geral;
    case "vermelhas":
      return a.resumo.disciplinas_vermelho;
    case "quedas":
      return a.quedas;
    default: {
      const id = Number(coluna.slice(5));
      return a.disciplinas.find((d) => d.disciplina_id === id)?.media ?? null;
    }
  }
}

function Cabecalho({
  coluna,
  ordem,
  aoOrdenar,
  children,
  alinhar = "left",
  titulo,
}: {
  coluna: Coluna;
  ordem: { coluna: Coluna; desc: boolean };
  aoOrdenar: (c: Coluna) => void;
  children: React.ReactNode;
  alinhar?: "left" | "right" | "center";
  titulo?: string;
}) {
  const ativa = ordem.coluna === coluna;
  const Icone = ativa ? (ordem.desc ? ArrowDown : ArrowUp) : ArrowUpDown;
  return (
    <th
      scope="col"
      aria-sort={ativa ? (ordem.desc ? "descending" : "ascending") : "none"}
      className={cx("px-2 py-2 font-medium", alinhar === "right" && "text-right", alinhar === "center" && "text-center")}
    >
      <button
        type="button"
        onClick={() => aoOrdenar(coluna)}
        title={titulo}
        className={cx("inline-flex items-center gap-1 hover:text-tinta", ativa && "text-tinta")}
      >
        {children}
        <Icone className={cx("size-3", !ativa && "opacity-40")} aria-hidden />
      </button>
    </th>
  );
}

export function Turma() {
  const { turmaId } = useParams();
  const id = Number(turmaId);
  const navegar = useNavigate();
  const { versaoDados } = useAplicacao();
  const [busca, setBusca] = useSearchParams();
  const periodo = Number(busca.get("periodo")) || undefined;
  const disciplinaId = Number(busca.get("disciplina")) || undefined;
  const recorte: Recorte = busca.get("recorte") === "periodo" ? "periodo" : "acumulado";
  const [visao, setVisao] = useState<Visao>("tabela");
  const [texto, setTexto] = useState("");
  const [filtroSemaforo, setFiltroSemaforo] = useState<Semaforo | "">("");
  const [ordem, setOrdem] = useState<{ coluna: Coluna; desc: boolean }>({ coluna: "semaforo", desc: true });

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

  const dados = useRecurso(
    (s) => painel.turma(id, { periodo, recorte, disciplina_id: disciplinaId }, { sinal: s }),
    [id, periodo, recorte, disciplinaId, versaoDados],
    Number.isInteger(id) && id > 0,
  );
  const p = dados.dados;

  const linhas = useMemo(() => {
    if (!p) return [];
    const termo = texto.trim().toLocaleLowerCase("pt-BR");
    const filtradas = p.alunos.filter(
      (a) =>
        (!termo || a.nome.toLocaleLowerCase("pt-BR").includes(termo) || a.matricula_sige.includes(termo)) &&
        (!filtroSemaforo || a.resumo.semaforo === filtroSemaforo),
    );
    return filtradas.sort((a, b) => {
      const r = comparar(valorOrdenacao(a, ordem.coluna), valorOrdenacao(b, ordem.coluna));
      const final = ordem.desc ? -r : r;
      return final || comparar(a.nome, b.nome);
    });
  }, [p, texto, filtroSemaforo, ordem]);

  function ordenar(coluna: Coluna) {
    setOrdem((o) => (o.coluna === coluna ? { coluna, desc: !o.desc } : { coluna, desc: coluna !== "nome" && coluna !== "chamada" }));
  }

  if (dados.erro) {
    return (
      <>
        <CabecalhoPagina titulo="Turma" voltar={<Link to="/" className="text-marca-700 hover:underline">← Visão geral</Link>} />
        <CaixaErro erro={dados.erro} aoTentar={dados.recarregar} />
      </>
    );
  }
  if (!p) return <Carregando />;

  const disciplinasVisiveis = disciplinaId ? p.disciplinas.filter((d) => d.id === disciplinaId) : p.disciplinas;
  const k = p.kpis;

  return (
    <>
      <CabecalhoPagina
        voltar={
          <Link to="/" className="inline-flex items-center gap-1 text-marca-700 hover:underline">
            <ArrowLeft className="size-3.5" aria-hidden /> Visão geral
          </Link>
        }
        titulo={p.turma.nome}
        subtitulo={[p.turma.curso_nome, p.turma.turno, `Ano letivo ${p.turma.ano_letivo}`].filter(Boolean).join(" · ")}
        acoes={
          <>
            <LinkBotao to={`/conselhos?turma=${p.turma.id}`} icone={Presentation}>
              Conselhos da turma
            </LinkBotao>
            <MenuExportar
              opcoes={[
                {
                  chave: "dossie",
                  rotulo: "Dossiê da turma (PDF)",
                  descricao: "Indicadores, alunos × disciplinas, disciplinas críticas e quedas",
                  icone: ICONE_PDF,
                  acao: () => exportacoes.dossieTurma(p.turma.id, { periodo, recorte }),
                },
                {
                  chave: "xlsx",
                  rotulo: "Planilha Excel",
                  descricao: "Abas de alunos, disciplinas e quedas, com filtros prontos",
                  icone: ICONE_PLANILHA,
                  acao: () => exportacoes.planilhaTurma(p.turma.id, "xlsx", { periodo, recorte }),
                },
                {
                  chave: "csv",
                  rotulo: "CSV (alunos)",
                  descricao: "Separado por ponto e vírgula, abre direto no Excel",
                  icone: ICONE_PLANILHA,
                  acao: () => exportacoes.planilhaTurma(p.turma.id, "csv", { periodo, recorte }),
                },
              ]}
            />
          </>
        }
      />
      <BarraFiltros>
        <FiltroPeriodo
          periodos={p.periodos}
          periodo={periodo}
          referencia={p.periodo_referencia}
          recorte={recorte}
          aoMudarPeriodo={(v) => definir("periodo", v)}
          aoMudarRecorte={(r) => definir("recorte", r === "acumulado" ? undefined : r)}
        />
        <FiltroRotulo rotulo="Disciplina">
          <Selecao className="h-9 w-56" value={disciplinaId ?? ""} onChange={(e) => definir("disciplina", e.target.value || undefined)}>
            <option value="">Todas as disciplinas</option>
            {p.disciplinas.map((d) => (
              <option key={d.id} value={d.id}>
                {d.nome}
              </option>
            ))}
          </Selecao>
        </FiltroRotulo>
      </BarraFiltros>

      <div className={cx("grid grid-cols-2 gap-3 md:grid-cols-5", dados.carregando && "opacity-60")}>
        <Indicador rotulo="Alunos ativos" valor={k.alunos} detalhe={p.alunos_inativos.length ? `${p.alunos_inativos.length} inativo(s)` : undefined} />
        <Indicador rotulo="Risco alto" valor={k.vermelho} tom="vermelho" icone={OctagonAlert} detalhe={k.alunos ? pct((k.vermelho * 100) / k.alunos, 0) : undefined} />
        <Indicador rotulo="Atenção" valor={k.amarelo} tom="amarelo" icone={TriangleAlert} detalhe={k.alunos ? pct((k.amarelo * 100) / k.alunos, 0) : undefined} />
        <Indicador rotulo="Média da turma" valor={nota(k.media_geral)} detalhe={`${pct(k.percentual_medias_abaixo, 0)} das médias abaixo de ${nota(p.parametros.media_minima)}`} />
        <Indicador rotulo="Frequência" valor={pct(k.frequencia_geral)} detalhe={`${k.alunos_com_queda} aluno(s) com queda brusca`} />
      </div>

      <div className="mt-5">
        <Abas
          abas={[
            { valor: "tabela", rotulo: "Alunos", contagem: p.alunos.length },
            { valor: "dispersao", rotulo: "Faltas × notas" },
            { valor: "disciplinas", rotulo: "Disciplinas críticas" },
            { valor: "quedas", rotulo: "Quedas bruscas", contagem: p.quedas.length },
          ]}
          atual={visao}
          aoMudar={setVisao}
        />
      </div>

      {visao === "tabela" && (
        <Cartao className="mt-4 rounded-t-none border-t-0" semPadding>
          <div className="flex flex-wrap items-center gap-3 border-b border-grade px-4 py-3">
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-2.5 size-4 text-tinta-2" aria-hidden />
              <Entrada
                className="h-9 w-64 pl-8"
                placeholder="Buscar aluno ou matrícula"
                aria-label="Buscar aluno"
                value={texto}
                onChange={(e) => setTexto(e.target.value)}
              />
            </div>
            <Selecao
              className="h-9 w-44"
              aria-label="Filtrar por situação"
              value={filtroSemaforo}
              onChange={(e) => setFiltroSemaforo(e.target.value as Semaforo | "")}
            >
              <option value="">Todas as situações</option>
              {(["vermelho", "amarelo", "verde", "sem_dados"] as const).map((s) => (
                <option key={s} value={s}>
                  {ROTULO_SEMAFORO[s]}
                </option>
              ))}
            </Selecao>
            <div className="ml-auto">
              <LegendaSemaforo itens={["vermelho", "amarelo", "verde"]} />
            </div>
          </div>
          {linhas.length === 0 ? (
            <Vazio titulo="Nenhum aluno encontrado" />
          ) : (
            <div className="relative overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="text-xs text-tinta-2">
                  <tr className="border-b border-grade">
                    <Cabecalho coluna="chamada" ordem={ordem} aoOrdenar={ordenar}>
                      Nº
                    </Cabecalho>
                    <Cabecalho coluna="nome" ordem={ordem} aoOrdenar={ordenar}>
                      Aluno
                    </Cabecalho>
                    <Cabecalho coluna="semaforo" ordem={ordem} aoOrdenar={ordenar}>
                      Situação
                    </Cabecalho>
                    <Cabecalho coluna="media" ordem={ordem} aoOrdenar={ordenar} alinhar="right">
                      Média
                    </Cabecalho>
                    <Cabecalho coluna="frequencia" ordem={ordem} aoOrdenar={ordenar} alinhar="right">
                      Freq.
                    </Cabecalho>
                    <Cabecalho coluna="vermelhas" ordem={ordem} aoOrdenar={ordenar} alinhar="center" titulo="Disciplinas em risco alto">
                      Disc. risco
                    </Cabecalho>
                    <Cabecalho coluna="quedas" ordem={ordem} aoOrdenar={ordenar} alinhar="center">
                      Quedas
                    </Cabecalho>
                    {disciplinasVisiveis.map((d) => (
                      <Cabecalho key={d.id} coluna={`disc:${d.id}`} ordem={ordem} aoOrdenar={ordenar} alinhar="center" titulo={d.nome}>
                        <span className="max-w-16 truncate">{d.nome}</span>
                      </Cabecalho>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {linhas.map((a) => (
                    <tr
                      key={a.aluno_id}
                      className="cursor-pointer border-b border-grade last:border-0 hover:bg-plano"
                      onClick={() => navegar(`/alunos/${a.aluno_id}?turma=${p.turma.id}`)}
                    >
                      <td className="px-2 py-2 text-tinta-2 tabular">{a.numero_chamada ?? "—"}</td>
                      <td className="px-2 py-2">
                        <Link
                          to={`/alunos/${a.aluno_id}?turma=${p.turma.id}`}
                          className="block min-w-44 font-medium text-marca-700 hover:underline"
                          onClick={(e) => e.stopPropagation()}
                        >
                          {a.nome}
                        </Link>
                      </td>
                      <td className="px-2 py-2">
                        <BadgeSemaforo semaforo={a.resumo.semaforo} />
                      </td>
                      <td className="px-2 py-2 text-right font-medium tabular">{nota(a.resumo.media_geral)}</td>
                      <td className="px-2 py-2 text-right tabular">{pct(a.resumo.frequencia_geral)}</td>
                      <td className="px-2 py-2 text-center tabular">{a.resumo.disciplinas_vermelho || "—"}</td>
                      <td className="px-2 py-2 text-center">
                        {a.quedas > 0 ? (
                          <span className="inline-flex items-center gap-0.5 text-critico-texto" title={`${a.quedas} alerta(s) de queda`}>
                            <TrendingDown className="size-3.5" aria-hidden />
                            {a.quedas}
                          </span>
                        ) : (
                          "—"
                        )}
                      </td>
                      {disciplinasVisiveis.map((d) => {
                        const c = a.disciplinas.find((x) => x.disciplina_id === d.id);
                        if (!c) return <td key={d.id} className="px-1 py-1 text-center text-tinta-2">—</td>;
                        const s = STATUS[c.semaforo];
                        const descricao = `${d.nome}: ${ROTULO_SEMAFORO[c.semaforo]}. Média ${nota(c.media)}, frequência ${pct(c.frequencia)}${
                          c.faltas_restantes !== null ? `, ${c.faltas_restantes} falta(s) restante(s)` : ""
                        }`;
                        return (
                          <td key={d.id} className="px-1 py-1 text-center">
                            <span
                              title={descricao}
                              className="inline-flex min-w-12 items-center justify-center gap-0.5 rounded px-1 py-0.5 text-xs font-semibold tabular"
                              style={{ backgroundColor: c.semaforo === "verde" ? "transparent" : s.fundo, color: c.semaforo === "verde" ? undefined : s.texto }}
                            >
                              {c.semaforo !== "verde" && c.semaforo !== "sem_dados" && <IconeSemaforo semaforo={c.semaforo} className="size-3" />}
                              {nota(c.media)}
                              <span className="sr-only">{descricao}</span>
                            </span>
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {p.alunos_inativos.length > 0 && (
            <div className="flex flex-wrap items-center gap-2 border-t border-grade px-4 py-3 text-xs text-tinta-2">
              <UserX className="size-4" aria-hidden /> Fora das estatísticas:
              {p.alunos_inativos.map((a) => (
                <Link key={a.aluno_id} to={`/alunos/${a.aluno_id}?turma=${p.turma.id}`} className="hover:underline">
                  <Etiqueta>
                    {a.nome} ({ROTULO_SITUACAO[a.situacao].toLowerCase()})
                  </Etiqueta>
                </Link>
              ))}
            </div>
          )}
        </Cartao>
      )}

      {visao === "dispersao" && (
        <Cartao
          className="mt-4"
          titulo="Faltas × notas"
          subtitulo={`Cada ponto é um aluno (média geral × frequência geral)${disciplinaId ? " na disciplina filtrada" : ""}.`}
        >
          {p.dispersao.length === 0 ? (
            <Vazio titulo="Sem alunos com média e frequência para posicionar" />
          ) : (
            <DispersaoQuadrantes
              pontos={p.dispersao}
              parametros={p.parametros}
              contagem={p.quadrantes}
              aoClicar={(alunoId) => navegar(`/alunos/${alunoId}?turma=${p.turma.id}`)}
            />
          )}
        </Cartao>
      )}

      {visao === "disciplinas" && (
        <div className="mt-4 grid gap-5 lg:grid-cols-5">
          <Cartao className="lg:col-span-3" titulo="Ranking de disciplinas críticas" subtitulo="% de alunos com média abaixo da mínima.">
            <RankingDisciplinas disciplinas={p.disciplinas_criticas} aoClicar={(d) => definir("disciplina", d)} />
          </Cartao>
          <Cartao className="lg:col-span-2" titulo="Detalhes" semPadding>
            <table className="w-full text-sm">
              <thead className="text-left text-xs text-tinta-2">
                <tr className="border-b border-grade">
                  <th className="px-4 py-2 font-medium">Disciplina</th>
                  <th className="px-2 py-2 text-right font-medium">Média</th>
                  <th className="px-2 py-2 text-right font-medium">Freq.</th>
                  <th className="px-4 py-2 text-right font-medium">Risco alto</th>
                </tr>
              </thead>
              <tbody>
                {p.disciplinas_criticas.map((d) => (
                  <tr key={d.disciplina_id} className="border-b border-grade last:border-0">
                    <td className="px-4 py-2">
                      <p className="font-medium">{d.nome}</p>
                      {d.professor_nome && <p className="text-xs text-tinta-2">{d.professor_nome}</p>}
                    </td>
                    <td className="px-2 py-2 text-right tabular">{nota(d.media)}</td>
                    <td className="px-2 py-2 text-right tabular">{pct(d.frequencia_media)}</td>
                    <td className="px-4 py-2 text-right tabular">{d.alunos_vermelho}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Cartao>
        </div>
      )}

      {visao === "quedas" && (
        <Cartao className="mt-4" semPadding>
          {p.quedas.length === 0 ? (
            <Vazio titulo="Nenhuma queda brusca no período de referência" />
          ) : (
            <ul className="divide-y divide-grade">
              {p.quedas.map((q, i) => (
                <li key={i} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-3 text-sm">
                  <TrendingDown className="size-4 text-critico" aria-hidden />
                  <Link to={`/alunos/${q.aluno_id}?turma=${q.turma_id}`} className="font-medium text-marca-700 hover:underline">
                    {q.aluno_nome}
                  </Link>
                  <Etiqueta tom={q.tipo === "nota" ? "critico" : "alerta"}>{q.tipo === "nota" ? "Nota" : "Faltas"}</Etiqueta>
                  <span>
                    <strong>{q.disciplina_nome}:</strong> {q.descricao}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Cartao>
      )}
    </>
  );
}
