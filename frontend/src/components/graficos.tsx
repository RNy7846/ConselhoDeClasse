// Gráficos do painel. Regras (método de dataviz): marcas finas, um único eixo y, grade
// recessiva, texto nas tintas do sistema (nunca na cor da série), tooltip em toda marca,
// status sempre com ícone + rótulo e uma alternativa em tabela nas telas que os usam.

import { useState, type ReactNode } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  LabelList,
  Line,
  LineChart,
  ReferenceArea,
  ReferenceLine,
  ResponsiveContainer,
  Scatter,
  ScatterChart,
  Tooltip,
  XAxis,
  YAxis,
  type TooltipContentProps,
} from "recharts";

import type {
  CelulaMapa,
  DisciplinaCritica,
  FichaAluno,
  ItemRef,
  Parametros,
  PontoDispersao,
  Quadrante,
  Semaforo,
  TurmaResumo,
} from "../api/tipos";
import { corDivergente, corSequencial, SERIE, STATUS, tintaSobre } from "../lib/cores";
import { nota, pct, ROTULO_QUADRANTE, ROTULO_SEMAFORO } from "../lib/formato";
import { IconeSemaforo, cx } from "./ui";

type PropsTooltip = TooltipContentProps;

function CaixaTooltip({ children }: { children: ReactNode }) {
  return <div className="max-w-64 rounded-lg border border-borda bg-white px-3 py-2 text-xs shadow-lg">{children}</div>;
}

function dadoDoTooltip<T>(p: PropsTooltip): T | null {
  if (!p.active || !p.payload.length) return null;
  return (p.payload[0]?.payload as T | undefined) ?? null;
}

// O texto dos ticks herdaria o stroke do eixo (cinza de linha); texto usa a tinta secundária.
const EIXO = { stroke: SERIE.eixo, tickLine: false, fontSize: 12, tick: { fill: SERIE.tinta2, fontSize: 12 } } as const;

// ------------------------------------------------------------------ semáforo por turma
const ORDEM_STATUS: Semaforo[] = ["vermelho", "amarelo", "verde", "sem_dados"];

export function LegendaSemaforo({ itens = ORDEM_STATUS }: { itens?: Semaforo[] }) {
  return (
    <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-tinta-2">
      {itens.map((s) => (
        <li key={s} className="inline-flex items-center gap-1.5">
          <span className="size-2.5 rounded-sm" style={{ backgroundColor: STATUS[s].cor }} aria-hidden />
          <IconeSemaforo semaforo={s} className="size-3.5" />
          {ROTULO_SEMAFORO[s]}
        </li>
      ))}
    </ul>
  );
}

export function BarrasSemaforoTurmas({ turmas, aoClicar }: { turmas: TurmaResumo[]; aoClicar?: (turmaId: number) => void }) {
  const altura = Math.max(160, turmas.length * 38 + 40);
  return (
    <div>
      <LegendaSemaforo />
      <div style={{ height: altura }} className="mt-2">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={turmas} layout="vertical" margin={{ top: 4, right: 16, bottom: 4, left: 8 }} barCategoryGap={8}>
            <CartesianGrid horizontal={false} stroke={SERIE.grade} />
            <XAxis type="number" allowDecimals={false} {...EIXO} />
            <YAxis type="category" dataKey="nome" width={96} {...EIXO} />
            <Tooltip
              cursor={{ fill: "rgba(0,0,0,0.04)" }}
              content={(p: PropsTooltip) => {
                const t = dadoDoTooltip<TurmaResumo>(p);
                if (!t) return null;
                return (
                  <CaixaTooltip>
                    <p className="mb-1 font-semibold text-tinta">{t.nome}</p>
                    {ORDEM_STATUS.map((s) => (
                      <p key={s} className="flex items-center gap-1.5 text-tinta">
                        <IconeSemaforo semaforo={s} className="size-3.5" />
                        {ROTULO_SEMAFORO[s]}: <strong>{t[s]}</strong>
                      </p>
                    ))}
                    <p className="mt-1 text-tinta-2">
                      Média {nota(t.media_geral)} · Frequência {pct(t.frequencia_geral)}
                    </p>
                  </CaixaTooltip>
                );
              }}
            />
            {ORDEM_STATUS.map((s, i) => (
              <Bar
                key={s}
                dataKey={s}
                stackId="status"
                fill={STATUS[s].cor}
                stroke={SERIE.superficie}
                strokeWidth={2}
                radius={i === ORDEM_STATUS.length - 1 ? [0, 4, 4, 0] : 0}
                cursor={aoClicar ? "pointer" : undefined}
                onClick={(d: { payload?: TurmaResumo }) => d.payload && aoClicar?.(d.payload.turma_id)}
                isAnimationActive={false}
              />
            ))}
          </BarChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ mapa de calor
export type MetricaMapa = "media" | "percentual_abaixo";

export function MapaCalor({
  turmas,
  disciplinas,
  celulas,
  parametros,
  metrica,
  aoClicar,
}: {
  turmas: ItemRef[];
  disciplinas: ItemRef[];
  celulas: CelulaMapa[];
  parametros: Parametros;
  metrica: MetricaMapa;
  aoClicar?: (turmaId: number, disciplinaId: number) => void;
}) {
  const [foco, setFoco] = useState<{ celula: CelulaMapa; x: number; y: number } | null>(null);
  const indice = new Map(celulas.map((c) => [`${c.turma_id}:${c.disciplina_id}`, c]));
  const valor = (c: CelulaMapa) => (metrica === "media" ? c.media : c.percentual_abaixo);
  const cor = (c: CelulaMapa) =>
    metrica === "media" ? corDivergente(c.media, parametros.media_minima) : corSequencial(c.percentual_abaixo);
  const nomeTurma = new Map(turmas.map((t) => [t.id, t.nome]));
  const nomeDisc = new Map(disciplinas.map((d) => [d.id, d.nome]));

  return (
    <div className="relative" onMouseLeave={() => setFoco(null)}>
      <div className="relative overflow-x-auto">
        <table className="w-full border-separate border-spacing-0.5 text-xs">
          <thead>
            <tr>
              <th scope="col" className="sticky left-0 bg-white px-2 py-1 text-left font-medium text-tinta-2">
                Turma
              </th>
              {disciplinas.map((d) => (
                <th key={d.id} scope="col" className="min-w-16 px-1 py-1 text-center font-medium text-tinta-2">
                  {d.nome}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {turmas.map((t) => (
              <tr key={t.id}>
                <th scope="row" className="sticky left-0 whitespace-nowrap bg-white px-2 py-1 text-left font-medium">
                  {t.nome}
                </th>
                {disciplinas.map((d) => {
                  const c = indice.get(`${t.id}:${d.id}`);
                  if (!c) {
                    return (
                      <td key={d.id} className="rounded bg-plano text-center text-tinta-2/60" title="Disciplina não ofertada ou fora do seu escopo">
                        ·
                      </td>
                    );
                  }
                  const fundo = cor(c) ?? "#f6f7f9";
                  const v = valor(c);
                  return (
                    <td key={d.id} className="p-0">
                      <button
                        type="button"
                        className="h-9 w-full rounded font-semibold tabular outline-offset-1"
                        style={{ backgroundColor: fundo, color: tintaSobre(fundo) }}
                        onMouseEnter={(e) => {
                          const r = e.currentTarget.getBoundingClientRect();
                          const base = e.currentTarget.closest(".relative")?.getBoundingClientRect();
                          setFoco({ celula: c, x: r.left - (base?.left ?? 0) + r.width / 2, y: r.top - (base?.top ?? 0) });
                        }}
                        onFocus={(e) => {
                          const r = e.currentTarget.getBoundingClientRect();
                          const base = e.currentTarget.closest(".relative")?.getBoundingClientRect();
                          setFoco({ celula: c, x: r.left - (base?.left ?? 0) + r.width / 2, y: r.top - (base?.top ?? 0) });
                        }}
                        onBlur={() => setFoco(null)}
                        onClick={() => aoClicar?.(t.id, d.id)}
                        aria-label={`${t.nome}, ${d.nome}: média ${nota(c.media)}, ${pct(c.percentual_abaixo, 0)} abaixo da média`}
                      >
                        {metrica === "media" ? nota(v) : pct(v, 0)}
                      </button>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {foco && (
        <div
          className="pointer-events-none absolute z-10 -translate-x-1/2 -translate-y-full pb-2"
          style={{ left: foco.x, top: foco.y }}
        >
          <CaixaTooltip>
            <p className="font-semibold text-tinta">
              {nomeTurma.get(foco.celula.turma_id)} · {nomeDisc.get(foco.celula.disciplina_id)}
            </p>
            <p className="text-tinta">Média da turma: {nota(foco.celula.media)}</p>
            <p className="text-tinta">
              Abaixo da média: {foco.celula.abaixo_media} de {foco.celula.alunos_avaliados} ({pct(foco.celula.percentual_abaixo, 0)})
            </p>
            <p className="text-tinta-2">Frequência média: {pct(foco.celula.frequencia_media)}</p>
          </CaixaTooltip>
        </div>
      )}
      <LegendaMapa metrica={metrica} parametros={parametros} />
    </div>
  );
}

function LegendaMapa({ metrica, parametros }: { metrica: MetricaMapa; parametros: Parametros }) {
  if (metrica === "percentual_abaixo") {
    const passos = [0, 20, 40, 60, 80, 100];
    return (
      <div className="mt-3 flex items-center gap-2 text-xs text-tinta-2">
        <span>% de alunos abaixo da média:</span>
        <span className="tabular">0%</span>
        <span className="flex h-2.5 w-40 overflow-hidden rounded-sm">
          {passos.map((p) => (
            <span key={p} className="flex-1" style={{ backgroundColor: corSequencial(p) ?? undefined }} />
          ))}
        </span>
        <span className="tabular">100%</span>
      </div>
    );
  }
  const m = parametros.media_minima;
  const passos = [m - 3, m - 2, m - 1, m, m + 1, m + 2, m + 3];
  return (
    <div className="mt-3 flex flex-wrap items-center gap-2 text-xs text-tinta-2">
      <span>Média da turma (centro na mínima {nota(m)}):</span>
      <span className="tabular">{nota(m - 3)}</span>
      <span className="flex h-2.5 w-44 overflow-hidden rounded-sm">
        {passos.map((p) => (
          <span key={p} className="flex-1" style={{ backgroundColor: corDivergente(p, m) ?? undefined }} />
        ))}
      </span>
      <span className="tabular">{nota(m + 3)}</span>
    </div>
  );
}

// ------------------------------------------------------------------ dispersão faltas × notas
const POSICAO_QUADRANTE: Record<Quadrante, { x: "esq" | "dir"; y: "topo" | "base" }> = {
  bom_desempenho: { x: "dir", y: "topo" },
  dificuldade_aprendizagem: { x: "dir", y: "base" },
  atencao_frequencia: { x: "esq", y: "topo" },
  risco_infrequencia: { x: "esq", y: "base" },
};

export function DispersaoQuadrantes({
  pontos,
  parametros,
  contagem,
  aoClicar,
}: {
  pontos: PontoDispersao[];
  parametros: Parametros;
  contagem: Record<Quadrante, number>;
  aoClicar?: (alunoId: number) => void;
}) {
  const freqMin = Math.max(0, Math.min(parametros.frequencia_minima - 15, ...pontos.map((p) => Math.floor(p.frequencia / 5) * 5)));
  const corteX = parametros.frequencia_alerta;
  const corteY = parametros.media_minima;
  return (
    <div>
      <div className="relative h-80">
        <ResponsiveContainer width="100%" height="100%">
          <ScatterChart margin={{ top: 12, right: 16, bottom: 24, left: 0 }}>
            <CartesianGrid stroke={SERIE.grade} />
            <ReferenceArea x1={freqMin} x2={corteX} y1={0} y2={corteY} fill={STATUS.vermelho.cor} fillOpacity={0.05} />
            <XAxis
              type="number"
              dataKey="frequencia"
              name="Frequência"
              unit="%"
              domain={[freqMin, 100]}
              {...EIXO}
              label={{ value: "Frequência (%)", position: "insideBottom", offset: -14, fill: SERIE.tinta2, fontSize: 12 }}
            />
            <YAxis
              type="number"
              dataKey="media"
              name="Média"
              domain={[0, 10]}
              ticks={[0, 2, 4, 6, 8, 10]}
              width={40}
              {...EIXO}
              label={{ value: "Média", angle: -90, position: "insideLeft", offset: 14, fill: SERIE.tinta2, fontSize: 12 }}
            />
            <ReferenceLine x={corteX} stroke={SERIE.eixo} strokeDasharray="4 3" />
            <ReferenceLine x={parametros.frequencia_minima} stroke={STATUS.vermelho.cor} strokeOpacity={0.6} strokeDasharray="2 3" />
            <ReferenceLine y={corteY} stroke={SERIE.eixo} strokeDasharray="4 3" />
            <Tooltip
              cursor={{ strokeDasharray: "3 3", stroke: SERIE.eixo }}
              content={(p: PropsTooltip) => {
                const d = dadoDoTooltip<PontoDispersao>(p);
                if (!d) return null;
                return (
                  <CaixaTooltip>
                    <p className="font-semibold text-tinta">{d.nome}</p>
                    <p className="text-tinta">
                      Média {nota(d.media)} · Frequência {pct(d.frequencia)}
                    </p>
                    <p className="text-tinta-2">{ROTULO_QUADRANTE[d.quadrante]}</p>
                  </CaixaTooltip>
                );
              }}
            />
            <Scatter
              data={pontos}
              fill={SERIE.principal}
              stroke={SERIE.superficie}
              strokeWidth={2}
              cursor={aoClicar ? "pointer" : undefined}
              onClick={(d: { payload?: PontoDispersao }) => d.payload && aoClicar?.(d.payload.aluno_id)}
              isAnimationActive={false}
              shape={(props: { cx?: number; cy?: number }) => (
                <circle cx={props.cx} cy={props.cy} r={5} fill={SERIE.principal} fillOpacity={0.85} stroke={SERIE.superficie} strokeWidth={2} />
              )}
            />
          </ScatterChart>
        </ResponsiveContainer>
        {/* Rótulos dentro da área de plotagem: 24 px de margem + ~30 px do eixo X embaixo. */}
        {(Object.keys(POSICAO_QUADRANTE) as Quadrante[]).map((q) => {
          const pos = POSICAO_QUADRANTE[q];
          return (
            <div
              key={q}
              className={cx(
                "pointer-events-none absolute rounded bg-white/85 px-1.5 py-0.5 text-[11px] font-medium text-tinta-2",
                pos.x === "dir" ? "right-6" : "left-12",
                pos.y === "topo" ? "top-4" : "bottom-16",
              )}
            >
              {ROTULO_QUADRANTE[q]}: <span className="text-tinta">{contagem[q] ?? 0}</span>
            </div>
          );
        })}
      </div>
      <p className="mt-1 text-xs text-tinta-2">
        Linhas tracejadas: média mínima ({nota(corteY)}) e frequência de alerta ({pct(corteX, 0)}); a linha vermelha
        pontilhada marca a frequência mínima ({pct(parametros.frequencia_minima, 0)}). Clique em um ponto para abrir a ficha.
      </p>
    </div>
  );
}

// ------------------------------------------------------------------ ranking de disciplinas
export function RankingDisciplinas({ disciplinas, aoClicar }: { disciplinas: DisciplinaCritica[]; aoClicar?: (id: number) => void }) {
  const dados = disciplinas.map((d) => ({ ...d, valor: d.percentual_abaixo ?? 0 }));
  return (
    <div style={{ height: Math.max(140, dados.length * 34 + 24) }}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={dados} layout="vertical" margin={{ top: 0, right: 56, bottom: 0, left: 8 }} barCategoryGap={6}>
          <CartesianGrid horizontal={false} stroke={SERIE.grade} />
          <XAxis type="number" domain={[0, 100]} unit="%" {...EIXO} />
          <YAxis type="category" dataKey="nome" width={130} {...EIXO} />
          <Tooltip
            cursor={{ fill: "rgba(0,0,0,0.04)" }}
            content={(p: PropsTooltip) => {
              const d = dadoDoTooltip<DisciplinaCritica>(p);
              if (!d) return null;
              return (
                <CaixaTooltip>
                  <p className="font-semibold text-tinta">{d.nome}</p>
                  {d.professor_nome && <p className="text-tinta-2">{d.professor_nome}</p>}
                  <p className="text-tinta">
                    {d.abaixo_media} de {d.alunos_avaliados} abaixo da média ({pct(d.percentual_abaixo, 0)})
                  </p>
                  <p className="text-tinta">Média da turma {nota(d.media)} · Frequência {pct(d.frequencia_media)}</p>
                  <p className="text-tinta-2">{d.alunos_vermelho} aluno(s) em risco alto</p>
                </CaixaTooltip>
              );
            }}
          />
          <Bar
            dataKey="valor"
            fill={SERIE.principal}
            radius={[0, 4, 4, 0]}
            maxBarSize={22}
            cursor={aoClicar ? "pointer" : undefined}
            onClick={(d: { payload?: DisciplinaCritica }) => d.payload && aoClicar?.(d.payload.disciplina_id)}
            isAnimationActive={false}
          >
            <LabelList
              dataKey="valor"
              position="right"
              formatter={(v: unknown) => pct(typeof v === "number" ? v : null, 0)}
              style={{ fill: SERIE.tinta, fontSize: 12 }}
            />
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

// ------------------------------------------------------------------ evolução do aluno
export function EvolucaoAluno({ evolucao, parametros }: { evolucao: FichaAluno["evolucao"]; parametros: Parametros }) {
  return (
    <div>
      <ul className="mb-2 flex flex-wrap gap-4 text-xs text-tinta-2">
        <li className="inline-flex items-center gap-1.5">
          <span className="h-0.5 w-5 rounded" style={{ backgroundColor: SERIE.principal }} aria-hidden />
          Média do aluno
        </li>
        <li className="inline-flex items-center gap-1.5">
          <span className="w-5 border-t-2 border-dashed" style={{ borderColor: SERIE.referencia }} aria-hidden />
          Média da turma
        </li>
        <li className="inline-flex items-center gap-1.5">
          <span className="w-5 border-t border-dashed" style={{ borderColor: STATUS.vermelho.cor }} aria-hidden />
          Média mínima ({nota(parametros.media_minima)})
        </li>
      </ul>
      <div className="h-64">
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={evolucao} margin={{ top: 8, right: 24, bottom: 4, left: 0 }}>
            <CartesianGrid vertical={false} stroke={SERIE.grade} />
            <XAxis dataKey="periodo_nome" {...EIXO} />
            <YAxis domain={[0, 10]} ticks={[0, 2, 4, 6, 8, 10]} width={32} {...EIXO} />
            <ReferenceLine y={parametros.media_minima} stroke={STATUS.vermelho.cor} strokeOpacity={0.7} strokeDasharray="3 3" />
            <Tooltip
              cursor={{ stroke: SERIE.eixo }}
              content={(p: PropsTooltip) => {
                const d = dadoDoTooltip<FichaAluno["evolucao"][number]>(p);
                if (!d) return null;
                return (
                  <CaixaTooltip>
                    <p className="font-semibold text-tinta">{d.periodo_nome}</p>
                    <p className="text-tinta">Aluno: {nota(d.media_aluno)}</p>
                    <p className="text-tinta">Turma: {nota(d.media_turma)}</p>
                    <p className="text-tinta-2">Frequência do aluno: {pct(d.frequencia_aluno)}</p>
                  </CaixaTooltip>
                );
              }}
            />
            <Line
              type="linear"
              dataKey="media_turma"
              stroke={SERIE.referencia}
              strokeWidth={2}
              strokeDasharray="5 4"
              dot={{ r: 4, fill: SERIE.referencia, stroke: SERIE.superficie, strokeWidth: 2 }}
              isAnimationActive={false}
              connectNulls
            />
            <Line
              type="linear"
              dataKey="media_aluno"
              stroke={SERIE.principal}
              strokeWidth={2}
              dot={{ r: 5, fill: SERIE.principal, stroke: SERIE.superficie, strokeWidth: 2 }}
              activeDot={{ r: 6 }}
              isAnimationActive={false}
              connectNulls
            >
              <LabelList
                dataKey="media_aluno"
                position="top"
                offset={10}
                formatter={(v: unknown) => nota(typeof v === "number" ? v : null)}
                style={{ fill: SERIE.tinta, fontSize: 12, fontWeight: 600 }}
              />
            </Line>
          </LineChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}
