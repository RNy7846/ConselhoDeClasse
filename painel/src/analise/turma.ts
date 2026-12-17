// Análise de uma turma inteira a partir do JSON: tudo o que os painéis e os textos usam.
// Funções puras: mesmos dados e critérios ⇒ mesmo resultado.

import type { Aluno, Disciplina, Periodo, Registro, Turma } from "../dados/modelo";
import { nomeExibido } from "../dados/modelo";
import {
  celulaMapa,
  detectarQuedas,
  efetiva,
  frequencia,
  lancamento,
  media,
  resumirAluno,
  resumirDisciplina,
  simular,
  type AlertaQueda,
  type CelulaMapa,
  type Lancamento,
  type Parametros,
  type ResumoAluno,
  type ResumoDisciplina,
  type Semaforo,
  type Simulacao,
} from "./motor";

export type Grupo = "apoio" | "atencao" | "caminho";
export const GRUPOS: readonly Grupo[] = ["apoio", "atencao", "caminho"];

export const ROTULO_GRUPO: Record<Grupo, string> = {
  apoio: "Precisa de apoio",
  atencao: "Em atenção",
  caminho: "No caminho certo",
};

export const DESCRICAO_GRUPO: Record<Grupo, string> = {
  apoio: "Média ou frequência abaixo da mínima em alguma disciplina, frequência geral abaixo da mínima ou limite de faltas ultrapassado.",
  atencao: "Média ou frequência perto do limite em alguma disciplina, ou queda brusca de nota no período mais recente.",
  caminho: "Notas e frequência dentro do esperado em todas as disciplinas.",
};

/** Cor e ícone de cada grupo reaproveitam o semáforo (sempre acompanhados do rótulo). */
export const TOM_GRUPO: Record<Grupo, Semaforo> = { apoio: "vermelho", atencao: "amarelo", caminho: "verde" };

/** Variação na média geral entre os dois últimos períodos que conta como "melhorou"/"caiu". */
export const LIMIAR_VARIACAO = 1.0;
/** Faltas restantes a partir das quais o aluno entra na lista "perto do limite de faltas". */
export const LIMIAR_FALTAS_RESTANTES = 5;
/** % de alunos abaixo da média que caracteriza dificuldade coletiva numa disciplina. */
export const LIMIAR_DIFICULDADE_COLETIVA = 40;

export interface DisciplinaDoAluno {
  disciplina: Disciplina;
  nome: string; // nome único dentro da turma
  lancamentos: Lancamento[]; // um por período com registro, em ordem
  resumo: ResumoDisciplina;
  quedas: AlertaQueda[];
  simulacao: Simulacao;
  mediaTurma: number | null;
}

export interface PontoEvolucao {
  ordem: number;
  nome: string;
  mediaAluno: number | null;
  mediaTurma: number | null;
  frequenciaAluno: number | null;
  frequenciaTurma: number | null;
}

export interface AnaliseAluno {
  aluno: Aluno;
  nome: string; // nome exibido (social, se houver)
  disciplinas: DisciplinaDoAluno[];
  resumo: ResumoAluno;
  grupo: Grupo | null; // null: sem nenhum dado
  quedasRecentes: { disciplina: string; alerta: AlertaQueda }[]; // no período mais recente
  evolucao: PontoEvolucao[];
  variacaoRecente: number | null; // média do último período − média do anterior
}

export interface DisciplinaDaTurma {
  disciplina: Disciplina;
  nome: string;
  celula: CelulaMapa;
  mediaPorPeriodo: (number | null)[]; // na ordem de `periodos`
  dificuldadeColetiva: boolean;
}

export interface AnaliseTurma {
  turma: Turma;
  periodos: Periodo[];
  ultimoPeriodo: Periodo | null; // mais recente com alguma nota
  periodoAnterior: Periodo | null;
  proximoPeriodo: Periodo | null; // primeiro sem nenhuma nota
  alunos: AnaliseAluno[]; // ativos, em ordem alfabética
  inativos: Aluno[];
  grupos: Record<Grupo, AnaliseAluno[]>;
  semDados: AnaliseAluno[];
  ranking: AnaliseAluno[]; // da pior para a melhor situação (ver compararSituacao)
  disciplinas: DisciplinaDaTurma[]; // da maior para a menor dificuldade
  evolucao: { ordem: number; nome: string; media: number | null; frequencia: number | null }[];
  mediaGeral: number | null;
  frequenciaGeral: number | null;
  melhoraram: AnaliseAluno[]; // maior subida primeiro
  cairam: AnaliseAluno[]; // maior queda primeiro
  frequencia: { abaixo: AnaliseAluno[]; alerta: AnaliseAluno[]; adequada: AnaliseAluno[] };
  pertoDoLimite: { analise: AnaliseAluno; disciplina: DisciplinaDoAluno }[];
}

const comparar = (a: string, b: string) => a.localeCompare(b, "pt-BR");

/** Peso de cada grupo no ranking: maior = situação mais grave. */
const PESO_GRUPO: Record<Grupo, number> = { apoio: 3, atencao: 2, caminho: 1 };

/** Critérios do ranking, na ordem em que desempatam (texto para a tela). */
export const CRITERIOS_RANKING: readonly string[] = [
  "o grupo (primeiro quem precisa de apoio, depois quem está em atenção, por fim quem está no caminho certo)",
  "frequência geral abaixo da mínima",
  "mais disciplinas em situação crítica",
  "mais disciplinas no limite",
  "menor média geral",
  "menor frequência geral",
];

/** Menor valor primeiro; sem valor (null) por último. */
function menorPrimeiro(x: number | null, y: number | null): number {
  if (x === null || y === null) return x === y ? 0 : x === null ? 1 : -1;
  return x - y;
}

/**
 * Ordem do ranking "da pior para a melhor situação": negativo quando `a` está pior que `b`.
 * Segue CRITERIOS_RANKING e, no empate, a ordem alfabética. Quem não tem nenhuma nota vai para o fim.
 */
export function compararSituacao(a: AnaliseAluno, b: AnaliseAluno, params: Parametros): number {
  const peso = (x: AnaliseAluno) => (x.grupo ? PESO_GRUPO[x.grupo] : 0);
  const freqBaixa = (x: AnaliseAluno) =>
    x.resumo.frequenciaGeral !== null && x.resumo.frequenciaGeral < params.frequenciaMinima - 1e-9 ? 1 : 0;
  return (
    peso(b) - peso(a) ||
    freqBaixa(b) - freqBaixa(a) ||
    b.resumo.disciplinasVermelho - a.resumo.disciplinasVermelho ||
    b.resumo.disciplinasAmarelo - a.resumo.disciplinasAmarelo ||
    menorPrimeiro(a.resumo.mediaGeral, b.resumo.mediaGeral) ||
    menorPrimeiro(a.resumo.frequenciaGeral, b.resumo.frequenciaGeral) ||
    comparar(a.nome, b.nome)
  );
}

/** Nomes de disciplina únicos (o motor usa o nome como chave dos motivos). */
function nomesUnicos(disciplinas: readonly Disciplina[]): Map<string, string> {
  const contagem = new Map<string, number>();
  for (const d of disciplinas) contagem.set(d.nome, (contagem.get(d.nome) ?? 0) + 1);
  return new Map(disciplinas.map((d) => [d.codigo, (contagem.get(d.nome) ?? 0) > 1 ? `${d.nome} (${d.codigo})` : d.nome]));
}

export function analisarTurma(turma: Turma, periodos: readonly Periodo[], criterios: Parametros): AnaliseTurma {
  const params: Parametros = { ...criterios, numeroPeriodos: Math.max(1, periodos.length) };
  const ordenados = [...periodos].sort((a, b) => a.ordem - b.ordem);
  const nomes = nomesUnicos(turma.disciplinas);

  const indice = new Map<string, Registro[]>();
  for (const r of turma.registros) {
    const chave = `${r.matricula}|${r.disciplina}`;
    const lista = indice.get(chave) ?? [];
    lista.push(r);
    indice.set(chave, lista);
  }

  const ativos = turma.alunos.filter((a) => a.ativo);
  const inativos = turma.alunos.filter((a) => !a.ativo).sort((a, b) => comparar(nomeExibido(a), nomeExibido(b)));
  const matriculasAtivas = new Set(ativos.map((a) => a.matricula));

  // Período mais recente com alguma nota (de alunos ativos) e o anterior a ele.
  const comNota = new Set(
    turma.registros.filter((r) => matriculasAtivas.has(r.matricula) && efetiva(lancamento(r.periodo, r)) !== null).map((r) => r.periodo),
  );
  const periodosComNota = ordenados.filter((p) => comNota.has(p.ordem));
  const ultimoPeriodo = periodosComNota.at(-1) ?? null;
  const periodoAnterior = periodosComNota.at(-2) ?? null;
  const proximoPeriodo = ordenados.find((p) => !comNota.has(p.ordem) && (!ultimoPeriodo || p.ordem > ultimoPeriodo.ordem)) ?? null;

  const alunos: AnaliseAluno[] = ativos.map((aluno) => {
    const disciplinas: DisciplinaDoAluno[] = turma.disciplinas.map((d) => {
      const lancs = (indice.get(`${aluno.matricula}|${d.codigo}`) ?? [])
        .map((r) => lancamento(r.periodo, r))
        .sort((a, b) => a.periodo - b.periodo);
      return {
        disciplina: d,
        nome: nomes.get(d.codigo) ?? d.nome,
        lancamentos: lancs,
        resumo: resumirDisciplina(lancs, params, d.cargaHorariaAnual),
        quedas: detectarQuedas(lancs, params),
        simulacao: simular(lancs, params),
        mediaTurma: null,
      };
    });
    const resumo = resumirAluno(Object.fromEntries(disciplinas.map((d) => [d.nome, d.resumo])), params);
    const quedasRecentes = ultimoPeriodo
      ? disciplinas.flatMap((d) =>
          d.quedas.filter((q) => q.periodo === ultimoPeriodo.ordem).map((alerta) => ({ disciplina: d.nome, alerta })),
        )
      : [];
    const evolucao: PontoEvolucao[] = ordenados.map((p) => {
      const doPeriodo = disciplinas.flatMap((d) => d.lancamentos.filter((lc) => lc.periodo === p.ordem));
      const faltas = doPeriodo.reduce((s, lc) => s + Math.max(0, lc.faltas), 0);
      const aulas = doPeriodo.reduce((s, lc) => s + (lc.aulasDadas ?? 0), 0);
      return {
        ordem: p.ordem,
        nome: p.nome,
        mediaAluno: media(doPeriodo.map(efetiva)),
        mediaTurma: null,
        frequenciaAluno: frequencia(faltas, aulas),
        frequenciaTurma: null,
      };
    });
    const noUltimo = evolucao.find((e) => e.ordem === ultimoPeriodo?.ordem)?.mediaAluno ?? null;
    const noAnterior = evolucao.find((e) => e.ordem === periodoAnterior?.ordem)?.mediaAluno ?? null;

    let grupo: Grupo | null;
    if (resumo.semaforo === "vermelho") grupo = "apoio";
    else if (resumo.semaforo === "amarelo" || quedasRecentes.some((q) => q.alerta.tipo === "nota")) grupo = "atencao";
    else if (resumo.semaforo === "verde") grupo = "caminho";
    else grupo = null;

    return {
      aluno,
      nome: nomeExibido(aluno),
      disciplinas,
      resumo,
      grupo,
      quedasRecentes,
      evolucao,
      variacaoRecente: noUltimo !== null && noAnterior !== null ? noUltimo - noAnterior : null,
    };
  });
  alunos.sort((a, b) => comparar(a.nome, b.nome));

  // Médias da turma por disciplina e por período (alunos ativos).
  const disciplinas: DisciplinaDaTurma[] = turma.disciplinas.map((d, i) => {
    const celula = celulaMapa(
      alunos.map((a) => a.disciplinas[i]?.resumo.media ?? null),
      alunos.map((a) => a.disciplinas[i]?.resumo.frequencia ?? null),
      params,
    );
    for (const a of alunos) {
      const dd = a.disciplinas[i];
      if (dd) dd.mediaTurma = celula.media;
    }
    return {
      disciplina: d,
      nome: nomes.get(d.codigo) ?? d.nome,
      celula,
      mediaPorPeriodo: ordenados.map((p) =>
        media(alunos.map((a) => (a.disciplinas[i]?.lancamentos.find((lc) => lc.periodo === p.ordem) ?? null)).map((lc) => (lc ? efetiva(lc) : null))),
      ),
      dificuldadeColetiva: (celula.percentualAbaixo ?? 0) >= LIMIAR_DIFICULDADE_COLETIVA,
    };
  });
  disciplinas.sort(
    (a, b) =>
      (b.celula.percentualAbaixo ?? -1) - (a.celula.percentualAbaixo ?? -1) ||
      (a.celula.media ?? 99) - (b.celula.media ?? 99) ||
      comparar(a.nome, b.nome),
  );

  const evolucao = ordenados.map((p, i) => {
    const mediaP = media(alunos.map((a) => a.evolucao[i]?.mediaAluno ?? null));
    const freqP = media(alunos.map((a) => a.evolucao[i]?.frequenciaAluno ?? null));
    for (const a of alunos) {
      const e = a.evolucao[i];
      if (e) {
        e.mediaTurma = mediaP;
        e.frequenciaTurma = freqP;
      }
    }
    return { ordem: p.ordem, nome: p.nome, media: mediaP, frequencia: freqP };
  });

  const grupos: Record<Grupo, AnaliseAluno[]> = { apoio: [], atencao: [], caminho: [] };
  const semDados: AnaliseAluno[] = [];
  for (const a of alunos) (a.grupo ? grupos[a.grupo] : semDados).push(a);

  const comVariacao = alunos.filter((a) => a.variacaoRecente !== null);
  const freqs = { abaixo: [] as AnaliseAluno[], alerta: [] as AnaliseAluno[], adequada: [] as AnaliseAluno[] };
  for (const a of alunos) {
    const f = a.resumo.frequenciaGeral;
    if (f === null) continue;
    if (f < params.frequenciaMinima - 1e-9) freqs.abaixo.push(a);
    else if (f < params.frequenciaAlerta - 1e-9) freqs.alerta.push(a);
    else freqs.adequada.push(a);
  }

  return {
    turma,
    periodos: ordenados,
    ultimoPeriodo,
    periodoAnterior,
    proximoPeriodo,
    alunos,
    inativos,
    grupos,
    semDados,
    ranking: [...alunos].sort((a, b) => compararSituacao(a, b, params)),
    disciplinas,
    evolucao,
    mediaGeral: media(alunos.map((a) => a.resumo.mediaGeral)),
    frequenciaGeral: media(alunos.map((a) => a.resumo.frequenciaGeral)),
    melhoraram: comVariacao
      .filter((a) => (a.variacaoRecente ?? 0) >= LIMIAR_VARIACAO - 1e-9)
      .sort((a, b) => (b.variacaoRecente ?? 0) - (a.variacaoRecente ?? 0)),
    cairam: comVariacao
      .filter((a) => (a.variacaoRecente ?? 0) <= -LIMIAR_VARIACAO + 1e-9)
      .sort((a, b) => (a.variacaoRecente ?? 0) - (b.variacaoRecente ?? 0)),
    frequencia: freqs,
    pertoDoLimite: alunos
      .flatMap((a) =>
        a.disciplinas
          .filter((d) => d.resumo.faltasRestantes !== null && d.resumo.faltasRestantes <= LIMIAR_FALTAS_RESTANTES)
          .map((d) => ({ analise: a, disciplina: d })),
      )
      .sort(
        (x, y) =>
          (x.disciplina.resumo.faltasRestantes ?? 0) - (y.disciplina.resumo.faltasRestantes ?? 0) || comparar(x.analise.nome, y.analise.nome),
      ),
  };
}
