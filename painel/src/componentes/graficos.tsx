// Gráficos do painel. Regras (método de dataviz): marcas finas, um único eixo y (nada de dois
// eixos: média e frequência ficam em gráficos separados), grade recessiva, texto nas tintas do
// sistema, legenda quando há duas ou mais séries, tooltip nas marcas e status sempre com ícone +
// rótulo. `largura` fixa o tamanho (impressão); sem ela, o gráfico acompanha a tela.

import { cloneElement, type ReactElement, type ReactNode } from "react";
import {
  CartesianGrid,
  LabelList,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
  type TooltipContentProps,
} from "recharts";

import type { Parametros, Semaforo } from "../analise/motor";
import { GRUPOS, ROTULO_GRUPO, TOM_GRUPO, type Grupo, type PontoEvolucao } from "../analise/turma";
import { SERIE, STATUS, corDivergente, tintaSobre } from "../lib/cores";
import { nota, pct } from "../lib/formato";
import { IconeSemaforo, cx } from "./ui";

const EIXO = { stroke: SERIE.eixo, tickLine: false, fontSize: 12, tick: { fill: SERIE.tinta2, fontSize: 12 } } as const;

function CaixaTooltip({ children }: { children: ReactNode }) {
  return <div className="max-w-64 rounded-lg border border-borda bg-white px-3 py-2 text-xs shadow-lg">{children}</div>;
}

function dadoDoTooltip<T>(p: TooltipContentProps): T | null {
  if (!p.active || !p.payload.length) return null;
  return (p.payload[0]?.payload as T | undefined) ?? null;
}

/** Tamanho fixo (impressão) ou responsivo (tela). */
function Moldura({ largura, altura, children }: { largura?: number | undefined; altura: number; children: ReactElement<{ width?: number; height?: number }> }) {
  if (largura) return cloneElement(children, { width: largura, height: altura });
  return (
    <div style={{ height: altura }}>
      <ResponsiveContainer width="100%" height="100%">
        {children}
      </ResponsiveContainer>
    </div>
  );
}

function ItemLegenda({ tipo, cor, children }: { tipo: "linha" | "tracejada" | "referencia"; cor: string; children: ReactNode }) {
  return (
    <li className="inline-flex items-center gap-1.5">
      {tipo === "linha" ? (
        <span className="h-0.5 w-5 rounded" style={{ backgroundColor: cor }} aria-hidden />
      ) : (
        <span className={cx("w-5 border-dashed", tipo === "tracejada" ? "border-t-2" : "border-t")} style={{ borderColor: cor }} aria-hidden />
      )}
      {children}
    </li>
  );
}

const rotuloPeriodo = (nome: string) => /^\d+\s*[ºª°]/.exec(nome)?.[0] ?? nome;

// ------------------------------------------------------------------ evolução do estudante
export function EvolucaoAluno({ evolucao, params, largura }: { evolucao: PontoEvolucao[]; params: Parametros; largura?: number }) {
  const dados = evolucao.map((e) => ({ ...e, rotulo: largura ? rotuloPeriodo(e.nome) : e.nome }));
  return (
    <figure>
      <ul className="mb-2 flex flex-wrap gap-4 text-xs text-tinta-2">
        <ItemLegenda tipo="linha" cor={SERIE.principal}>
          Média do estudante
        </ItemLegenda>
        <ItemLegenda tipo="tracejada" cor={SERIE.referencia}>
          Média da turma
        </ItemLegenda>
        <ItemLegenda tipo="referencia" cor={STATUS.vermelho.cor}>
          Média mínima ({nota(params.mediaMinima)})
        </ItemLegenda>
      </ul>
      <Moldura largura={largura} altura={largura ? 200 : 260}>
        <LineChart data={dados} margin={{ top: 18, right: 24, bottom: 4, left: 0 }}>
          <CartesianGrid vertical={false} stroke={SERIE.grade} />
          <XAxis dataKey="rotulo" {...EIXO} padding={{ left: 20, right: 20 }} />
          <YAxis domain={[0, 10]} ticks={[0, 2, 4, 6, 8, 10]} width={32} {...EIXO} />
          <ReferenceLine y={params.mediaMinima} stroke={STATUS.vermelho.cor} strokeOpacity={0.7} strokeDasharray="3 3" />
          {!largura && (
            <Tooltip
              cursor={{ stroke: SERIE.eixo }}
              content={(p: TooltipContentProps) => {
                const d = dadoDoTooltip<PontoEvolucao>(p);
                if (!d) return null;
                return (
                  <CaixaTooltip>
                    <p className="font-semibold text-tinta">{d.nome}</p>
                    <p className="text-tinta">Estudante: {nota(d.mediaAluno)}</p>
                    <p className="text-tinta">Turma: {nota(d.mediaTurma)}</p>
                    {d.frequenciaAluno !== null && <p className="text-tinta-2">Frequência do estudante: {pct(d.frequenciaAluno)}</p>}
                  </CaixaTooltip>
                );
              }}
            />
          )}
          <Line
            type="linear"
            dataKey="mediaTurma"
            stroke={SERIE.referencia}
            strokeWidth={2}
            strokeDasharray="5 4"
            dot={{ r: 3.5, fill: SERIE.referencia, stroke: SERIE.superficie, strokeWidth: 2 }}
            isAnimationActive={false}
          />
          <Line
            type="linear"
            dataKey="mediaAluno"
            stroke={SERIE.principal}
            strokeWidth={2}
            dot={{ r: 5, fill: SERIE.principal, stroke: SERIE.superficie, strokeWidth: 2 }}
            activeDot={{ r: 6 }}
            isAnimationActive={false}
          >
            <LabelList
              dataKey="mediaAluno"
              position="top"
              offset={10}
              formatter={(v: unknown) => (typeof v === "number" ? nota(v) : "")}
              style={{ fill: SERIE.tinta, fontSize: 12, fontWeight: 600 }}
            />
          </Line>
        </LineChart>
      </Moldura>
      <figcaption className="sr-only">
        Média do estudante por período: {evolucao.map((e) => `${e.nome} ${nota(e.mediaAluno)} (turma ${nota(e.mediaTurma)})`).join("; ")}.
      </figcaption>
    </figure>
  );
}

// ------------------------------------------------------------------ evolução da turma (uma série por gráfico)
interface PontoTurma {
  nome: string;
  valor: number | null;
}

function LinhaUnica({
  dados,
  dominio,
  referencias,
  formatar,
  rotuloSerie,
  largura,
}: {
  dados: PontoTurma[];
  dominio: [number, number];
  referencias: { valor: number; rotulo: string }[];
  formatar: (v: number | null) => string;
  rotuloSerie: string;
  largura?: number | undefined;
}) {
  const linhas = dados.map((d) => ({ ...d, rotulo: rotuloPeriodo(d.nome) }));
  return (
    <figure>
      <Moldura largura={largura} altura={190}>
        <LineChart data={linhas} margin={{ top: 18, right: 20, bottom: 4, left: 0 }}>
          <CartesianGrid vertical={false} stroke={SERIE.grade} />
          <XAxis dataKey="rotulo" {...EIXO} padding={{ left: 20, right: 20 }} />
          <YAxis domain={dominio} width={36} tickCount={5} allowDecimals={false} {...EIXO} />
          {referencias.map((r) => (
            <ReferenceLine key={r.rotulo} y={r.valor} stroke={STATUS.vermelho.cor} strokeOpacity={0.7} strokeDasharray="3 3" />
          ))}
          {!largura && (
            <Tooltip
              cursor={{ stroke: SERIE.eixo }}
              content={(p: TooltipContentProps) => {
                const d = dadoDoTooltip<PontoTurma>(p);
                return d ? (
                  <CaixaTooltip>
                    <p className="font-semibold text-tinta">{d.nome}</p>
                    <p className="text-tinta">
                      {rotuloSerie}: {formatar(d.valor)}
                    </p>
                  </CaixaTooltip>
                ) : null;
              }}
            />
          )}
          <Line
            type="linear"
            dataKey="valor"
            stroke={SERIE.principal}
            strokeWidth={2}
            dot={{ r: 4.5, fill: SERIE.principal, stroke: SERIE.superficie, strokeWidth: 2 }}
            isAnimationActive={false}
          >
            <LabelList
              dataKey="valor"
              position="top"
              offset={9}
              formatter={(v: unknown) => (typeof v === "number" ? formatar(v) : "")}
              style={{ fill: SERIE.tinta, fontSize: 12, fontWeight: 600 }}
            />
          </Line>
        </LineChart>
      </Moldura>
      <figcaption className="mt-1 flex flex-wrap gap-x-4 text-xs text-tinta-2">
        {referencias.map((r) => (
          <span key={r.rotulo} className="inline-flex items-center gap-1.5">
            <span className="w-5 border-t border-dashed" style={{ borderColor: STATUS.vermelho.cor }} aria-hidden />
            {r.rotulo}
          </span>
        ))}
        <span className="sr-only">
          {rotuloSerie} por período: {dados.map((d) => `${d.nome} ${formatar(d.valor)}`).join("; ")}.
        </span>
      </figcaption>
    </figure>
  );
}

export function MediaTurmaGrafico({ evolucao, params, largura }: { evolucao: { nome: string; media: number | null }[]; params: Parametros; largura?: number }) {
  return (
    <LinhaUnica
      dados={evolucao.map((e) => ({ nome: e.nome, valor: e.media }))}
      dominio={[0, 10]}
      referencias={[{ valor: params.mediaMinima, rotulo: `Média mínima (${nota(params.mediaMinima)})` }]}
      formatar={nota}
      rotuloSerie="Média da turma"
      largura={largura}
    />
  );
}

export function FrequenciaTurmaGrafico({
  evolucao,
  params,
  largura,
}: {
  evolucao: { nome: string; frequencia: number | null }[];
  params: Parametros;
  largura?: number;
}) {
  const menor = Math.min(params.frequenciaMinima, ...evolucao.map((e) => e.frequencia ?? 100));
  return (
    <LinhaUnica
      dados={evolucao.map((e) => ({ nome: e.nome, valor: e.frequencia }))}
      dominio={[Math.max(0, Math.floor((menor - 10) / 10) * 10), 100]}
      referencias={[{ valor: params.frequenciaMinima, rotulo: `Frequência mínima (${pct(params.frequenciaMinima, 0)})` }]}
      formatar={(v) => pct(v)}
      rotuloSerie="Frequência média"
      largura={largura}
    />
  );
}

// ------------------------------------------------------------------ grupos (barra segmentada)
export function BarraGrupos({ grupos, semDados = 0, compacta = false }: { grupos: Record<Grupo, unknown[]>; semDados?: number; compacta?: boolean }) {
  const itens: { chave: string; rotulo: string; tom: Semaforo; n: number }[] = [
    ...GRUPOS.map((g) => ({ chave: g, rotulo: ROTULO_GRUPO[g], tom: TOM_GRUPO[g], n: grupos[g].length })),
    ...(semDados ? [{ chave: "sem_dados", rotulo: "Sem dados", tom: "sem_dados" as Semaforo, n: semDados }] : []),
  ];
  const total = itens.reduce((s, i) => s + i.n, 0);
  if (!total) return <p className="text-sm text-tinta-2">Sem estudantes com dados.</p>;
  return (
    <figure>
      <div className={cx("flex w-full gap-0.5 overflow-hidden rounded-md", compacta ? "h-3" : "h-5")} aria-hidden>
        {itens
          .filter((i) => i.n > 0)
          .map((i) => (
            <div key={i.chave} title={`${i.rotulo}: ${i.n}`} style={{ width: `${(i.n * 100) / total}%`, backgroundColor: STATUS[i.tom].cor }} />
          ))}
      </div>
      <figcaption>
        <ul className={cx("mt-2 flex flex-wrap gap-x-4 gap-y-1 text-tinta-2", compacta ? "text-xs" : "text-sm")}>
          {itens.map((i) => (
            <li key={i.chave} className="inline-flex items-center gap-1.5">
              <IconeSemaforo semaforo={i.tom} className="size-3.5" />
              <span>
                {i.rotulo}: <strong className="tabular text-tinta">{i.n}</strong>
                {!compacta && <span className="tabular"> ({pct((i.n * 100) / total, 0)})</span>}
              </span>
            </li>
          ))}
        </ul>
      </figcaption>
    </figure>
  );
}

// ------------------------------------------------------------------ faltas usadas × limite do ano
export function BarraFaltas({ faltas, limite, restantes }: { faltas: number; limite: number | null; restantes: number | null }) {
  if (limite === null || restantes === null) return <span className="text-xs text-tinta-2">sem limite calculado</span>;
  const tom: Semaforo = restantes < 0 ? "vermelho" : restantes <= 5 ? "amarelo" : "verde";
  const largura = limite > 0 ? Math.min(100, (faltas * 100) / limite) : 100;
  return (
    <div className="flex items-center gap-2">
      <div className="h-2 w-28 shrink-0 overflow-hidden rounded-full bg-grade" aria-hidden>
        <div className="h-full rounded-full" style={{ width: `${largura}%`, backgroundColor: STATUS[tom].cor }} />
      </div>
      <span className="tabular text-xs text-tinta">
        {faltas} de {limite}
        <span className="text-tinta-2">
          {" "}
          · {restantes < 0 ? `passou ${-restantes}` : restantes === 0 ? "nenhuma restante" : `restam ${restantes}`}
        </span>
      </span>
    </div>
  );
}

// ------------------------------------------------------------------ célula de nota (escala divergente)
/** Nota com fundo na escala divergente centrada na média mínima (o número está sempre escrito). */
export function CelulaNota({
  valor,
  params,
  titulo,
  forte = false,
  marcador,
}: {
  valor: number | null;
  params: Parametros;
  titulo?: string;
  forte?: boolean;
  marcador?: string;
}) {
  const fundo = corDivergente(valor, params.mediaMinima);
  return (
    <td
      title={titulo}
      className={cx("tabular whitespace-nowrap px-2 py-1.5 text-center", forte && "font-semibold")}
      style={fundo ? { backgroundColor: fundo, color: tintaSobre(fundo) } : undefined}
    >
      {valor === null ? <span className="text-tinta-2/60">—</span> : nota(valor)}
      {marcador && <sup className="ml-0.5 text-[10px] font-semibold">{marcador}</sup>}
    </td>
  );
}

export function LegendaNotas({ params }: { params: Parametros }) {
  const amostras: [number, string][] = [
    [params.mediaMinima - 3, "bem abaixo"],
    [params.mediaMinima - 1, "abaixo"],
    [params.mediaMinima, `perto de ${nota(params.mediaMinima)}`],
    [params.mediaMinima + 1.5, "acima"],
    [params.mediaMinima + 3, "bem acima"],
  ];
  return (
    <ul className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-tinta-2" aria-label="Legenda das cores das notas">
      <li>Cor das notas em relação à média mínima:</li>
      {amostras.map(([v, rotulo]) => (
        <li key={rotulo} className="inline-flex items-center gap-1">
          <span className="size-3 rounded-sm border border-black/5" style={{ backgroundColor: corDivergente(v, params.mediaMinima) ?? undefined }} aria-hidden />
          {rotulo}
        </li>
      ))}
    </ul>
  );
}
