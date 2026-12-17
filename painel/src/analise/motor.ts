// Motor analítico: porte fiel de backend/analytics.py (funções puras, sem rede).
//
// Convenções
// - Notas de 0 a 10; null = nota não lançada (nunca é tratada como zero).
// - Nota efetiva de um período = maior valor entre a nota e a recuperação.
// - Média = média aritmética das notas efetivas lançadas (períodos com peso igual).
// - Frequência = (aulas dadas − faltas) / aulas dadas. Sem aulas dadas ⇒ null.
// - Limite anual de faltas = ⌊carga anual × (100 − frequência mínima) / 100⌋. Atingir o limite
//   exato ainda é aprovação; ultrapassá-lo reprova por falta.
// - Comparações com os limites usam tolerância: média 6,0 exata ou frequência 75% exata contam
//   como "no limite", não "abaixo". Não há arredondamento institucional (5,95 não vira 6,0).
//
// Semáforo (aluno × disciplina)
// - Vermelho: média abaixo da mínima, frequência abaixo da mínima ou limite de faltas ultrapassado.
// - Amarelo: média limítrofe (mínima ≤ média < mínima + margem) ou frequência abaixo do alerta.
// - Verde: nenhum dos anteriores. Sem dados: nem nota nem aula registrada.

const EPS = 1e-9;

export type Semaforo = "sem_dados" | "verde" | "amarelo" | "vermelho";
export const GRAVIDADE: Record<Semaforo, number> = { sem_dados: 0, verde: 1, amarelo: 2, vermelho: 3 };

export type Quadrante = "bom_desempenho" | "dificuldade_aprendizagem" | "risco_infrequencia" | "atencao_frequencia";
export const ROTULO_QUADRANTE: Record<Quadrante, string> = {
  bom_desempenho: "Bom desempenho",
  dificuldade_aprendizagem: "Dificuldade de aprendizagem",
  risco_infrequencia: "Risco por infrequência",
  atencao_frequencia: "Atenção à frequência",
};

export type SituacaoSimulacao = "aprovado" | "possivel" | "depende_da_final" | "reprovado";

export interface Parametros {
  mediaMinima: number;
  frequenciaMinima: number;
  frequenciaAlerta: number;
  quedaBruscaLimiar: number;
  saltoFaltasPp: number;
  mediaMinimaFinal: number;
  pesoMediaAnual: number;
  numeroPeriodos: number;
  margemLimitrofe: number;
  notaMaxima: number;
}

export const PARAMETROS_PADRAO: Readonly<Parametros> = Object.freeze({
  mediaMinima: 6.0,
  frequenciaMinima: 75.0,
  frequenciaAlerta: 80.0,
  quedaBruscaLimiar: 2.0,
  saltoFaltasPp: 15.0,
  mediaMinimaFinal: 5.0,
  pesoMediaAnual: 0.6,
  numeroPeriodos: 4,
  margemLimitrofe: 0.5,
  notaMaxima: 10.0,
});

/** Cria parâmetros a partir dos padrões, validando as faixas (lança Error com a explicação). */
export function criarParametros(parcial: Partial<Parametros> = {}): Parametros {
  const p = { ...PARAMETROS_PADRAO, ...parcial };
  if (!(p.mediaMinima > 0 && p.mediaMinima <= p.notaMaxima)) throw new Error("A média mínima precisa estar entre 0 e 10.");
  if (!(p.frequenciaMinima > 0 && p.frequenciaMinima <= p.frequenciaAlerta && p.frequenciaAlerta <= 100)) {
    throw new Error("A frequência mínima precisa ser maior que 0 e não pode passar do alerta (máximo 100%).");
  }
  if (!(p.pesoMediaAnual > 0 && p.pesoMediaAnual < 1)) throw new Error("O peso da média anual deve estar entre 0 e 1.");
  if (!(Number.isInteger(p.numeroPeriodos) && p.numeroPeriodos >= 1)) throw new Error("O número de períodos deve ser pelo menos 1.");
  return p;
}

// --------------------------------------------------------------------------- básicos
const ge = (a: number, b: number) => a >= b - EPS;
const lt = (a: number, b: number) => a < b - EPS;

/** Arredonda para cima na casa decimal (nota necessária nunca fica subestimada). */
function teto(valor: number, casas = 1): number {
  const fator = 10 ** casas;
  return Math.ceil(valor * fator - EPS) / fator;
}

/** Uma casa decimal com vírgula ("6,0"). */
export function fmt(valor: number): string {
  return valor.toFixed(1).replace(".", ",");
}

export function mediaAbaixo(valor: number | null, params: Parametros): boolean {
  return valor !== null && lt(valor, params.mediaMinima);
}

export function notaEfetiva(nota: number | null, recuperacao: number | null): number | null {
  const valores = [nota, recuperacao].filter((v): v is number => v !== null);
  return valores.length ? Math.max(...valores) : null;
}

export function media(valores: Iterable<number | null | undefined>): number | null {
  let soma = 0;
  let n = 0;
  for (const v of valores) {
    if (v !== null && v !== undefined) {
      soma += v;
      n++;
    }
  }
  return n ? soma / n : null;
}

/** Percentual de presença; null quando não houve aula registrada. */
export function frequencia(faltas: number, aulasDadas: number | null): number | null {
  if (!aulasDadas || aulasDadas <= 0) return null;
  const f = Math.min(Math.max(faltas, 0), aulasDadas);
  return ((aulasDadas - f) * 100) / aulasDadas;
}

export function percentualFaltas(faltas: number, aulasDadas: number | null): number | null {
  const freq = frequencia(faltas, aulasDadas);
  return freq === null ? null : 100 - freq;
}

/** Máximo de faltas no ano que ainda respeita a frequência mínima. */
export function limiteFaltas(cargaHorariaAnual: number | null, frequenciaMinima: number): number | null {
  if (!cargaHorariaAnual || cargaHorariaAnual <= 0) return null;
  return Math.floor((cargaHorariaAnual * (100 - frequenciaMinima)) / 100 + EPS);
}

/** Nota e faltas de um aluno numa disciplina, num período (identificado pela ordem). */
export interface Lancamento {
  periodo: number;
  nota: number | null;
  recuperacao: number | null;
  faltas: number;
  aulasDadas: number | null;
  aulasPrevistas: number | null;
}

export function lancamento(periodo: number, dados: Partial<Omit<Lancamento, "periodo">> = {}): Lancamento {
  return { periodo, nota: null, recuperacao: null, faltas: 0, aulasDadas: null, aulasPrevistas: null, ...dados };
}

export const efetiva = (lc: Lancamento) => notaEfetiva(lc.nota, lc.recuperacao);

/** Carga anual informada ou, na falta dela, aulas previstas médias × nº de períodos. */
export function cargaEstimada(lancamentos: readonly Lancamento[], cargaHorariaAnual: number | null, numeroPeriodos: number): number | null {
  if (cargaHorariaAnual && cargaHorariaAnual > 0) return cargaHorariaAnual;
  const previstas = media(lancamentos.map((lc) => (lc.aulasPrevistas ? lc.aulasPrevistas : null)));
  return previstas ? Math.round(previstas * numeroPeriodos) : null;
}

// ------------------------------------------------------------- resumo e semáforo
export interface ResumoDisciplina {
  media: number | null;
  notasLancadas: number;
  faltas: number;
  aulasDadas: number;
  frequencia: number | null;
  limiteFaltas: number | null;
  faltasRestantes: number | null; // negativo = limite ultrapassado
  faltasProjetadas: number | null; // no ritmo atual, até o fim do ano
  semaforo: Semaforo;
  motivos: string[];
}

export function resumirDisciplina(
  lancamentos: readonly Lancamento[],
  params: Parametros,
  cargaHorariaAnual: number | null = null,
  { considerarLimiteAnual = true }: { considerarLimiteAnual?: boolean } = {},
): ResumoDisciplina {
  const med = media(lancamentos.map(efetiva));
  const notasLancadas = lancamentos.filter((lc) => efetiva(lc) !== null).length;
  const faltas = lancamentos.reduce((s, lc) => s + Math.max(lc.faltas, 0), 0);
  const aulas = lancamentos.reduce((s, lc) => s + (lc.aulasDadas ?? 0), 0);
  const freq = frequencia(faltas, aulas);

  let limite: number | null = null;
  let restantes: number | null = null;
  let projetadas: number | null = null;
  if (considerarLimiteAnual) {
    const carga = cargaEstimada(lancamentos, cargaHorariaAnual, params.numeroPeriodos);
    limite = limiteFaltas(carga, params.frequenciaMinima);
    if (limite !== null && carga !== null) {
      restantes = limite - faltas;
      if (aulas > 0) projetadas = Math.ceil((faltas / aulas) * carga - EPS);
    }
  }

  const vermelhos: string[] = [];
  const amarelos: string[] = [];
  if (med !== null) {
    if (lt(med, params.mediaMinima)) vermelhos.push(`Média ${fmt(med)} abaixo da mínima (${fmt(params.mediaMinima)})`);
    else if (lt(med, params.mediaMinima + params.margemLimitrofe)) {
      amarelos.push(`Média ${fmt(med)} no limite (mínima ${fmt(params.mediaMinima)})`);
    }
  }
  if (freq !== null) {
    if (lt(freq, params.frequenciaMinima)) {
      vermelhos.push(`Frequência ${fmt(freq)}% abaixo da mínima (${fmt(params.frequenciaMinima)}%)`);
    } else if (lt(freq, params.frequenciaAlerta)) {
      amarelos.push(`Frequência ${fmt(freq)}% abaixo do alerta (${fmt(params.frequenciaAlerta)}%)`);
    }
  }
  // Ritmo de faltas acima do limite já aparece como frequência baixa; aqui só o irreversível.
  if (restantes !== null && restantes < 0) {
    vermelhos.push(`Limite anual de faltas ultrapassado (${faltas} de ${limite}): reprovação por falta`);
  }

  const semaforo: Semaforo = vermelhos.length
    ? "vermelho"
    : amarelos.length
      ? "amarelo"
      : med === null && freq === null
        ? "sem_dados"
        : "verde";
  return {
    media: med,
    notasLancadas,
    faltas,
    aulasDadas: aulas,
    frequencia: freq,
    limiteFaltas: limite,
    faltasRestantes: restantes,
    faltasProjetadas: projetadas,
    semaforo,
    motivos: [...vermelhos, ...amarelos],
  };
}

export function piorSemaforo(semaforos: Iterable<Semaforo>): Semaforo {
  let pior: Semaforo = "sem_dados";
  for (const s of semaforos) if (GRAVIDADE[s] > GRAVIDADE[pior]) pior = s;
  return pior;
}

/** Quadrantes faltas × notas: cortes na média mínima e no alerta de frequência. */
export function classificarQuadrante(mediaAluno: number | null, frequenciaAluno: number | null, params: Parametros): Quadrante | null {
  if (mediaAluno === null || frequenciaAluno === null) return null;
  const notaOk = ge(mediaAluno, params.mediaMinima);
  const presencaOk = ge(frequenciaAluno, params.frequenciaAlerta);
  if (notaOk && presencaOk) return "bom_desempenho";
  if (presencaOk) return "dificuldade_aprendizagem";
  if (notaOk) return "atencao_frequencia";
  return "risco_infrequencia";
}

export interface ResumoAluno {
  mediaGeral: number | null; // média das médias das disciplinas
  frequenciaGeral: number | null; // total de faltas ÷ total de aulas dadas
  semaforo: Semaforo;
  disciplinasVermelho: number;
  disciplinasAmarelo: number;
  disciplinasAbaixoMedia: number;
  disciplinasRiscoFalta: number;
  quadrante: Quadrante | null;
  motivos: string[];
}

/** `porDisciplina`: nome da disciplina → resumo (os nomes entram nos motivos). */
export function resumirAluno(porDisciplina: Readonly<Record<string, ResumoDisciplina>>, params: Parametros): ResumoAluno {
  const pares = Object.entries(porDisciplina);
  const resumos = pares.map(([, r]) => r);
  const med = media(resumos.map((r) => r.media));
  const faltas = resumos.reduce((s, r) => s + r.faltas, 0);
  const aulas = resumos.reduce((s, r) => s + r.aulasDadas, 0);
  const freq = frequencia(faltas, aulas);

  const abaixo = resumos.filter((r) => mediaAbaixo(r.media, params)).length;
  const riscoFalta = resumos.filter(
    (r) => (r.frequencia !== null && lt(r.frequencia, params.frequenciaMinima)) || (r.faltasRestantes !== null && r.faltasRestantes < 0),
  ).length;
  let semaforo = piorSemaforo(resumos.map((r) => r.semaforo));
  const motivos = [...pares]
    .sort((a, b) => GRAVIDADE[b[1].semaforo] - GRAVIDADE[a[1].semaforo])
    .flatMap(([nome, r]) => r.motivos.map((m) => `${nome}: ${m}`));
  if (freq !== null && lt(freq, params.frequenciaMinima)) {
    semaforo = "vermelho";
    motivos.unshift(`Frequência geral ${fmt(freq)}% abaixo da mínima`);
  }
  return {
    mediaGeral: med,
    frequenciaGeral: freq,
    semaforo,
    disciplinasVermelho: resumos.filter((r) => r.semaforo === "vermelho").length,
    disciplinasAmarelo: resumos.filter((r) => r.semaforo === "amarelo").length,
    disciplinasAbaixoMedia: abaixo,
    disciplinasRiscoFalta: riscoFalta,
    quadrante: classificarQuadrante(med, freq, params),
    motivos,
  };
}

// ------------------------------------------------------------------ quedas bruscas
export interface AlertaQueda {
  tipo: "nota" | "faltas";
  periodo: number;
  referencia: number; // média dos períodos anteriores
  atual: number;
  variacao: number; // nota: atual − referência (negativa); faltas: pontos percentuais (positiva)
}

export function descreverQueda(a: AlertaQueda): string {
  return a.tipo === "nota"
    ? `Queda de ${fmt(-a.variacao)} pontos no ${a.periodo}º período (${fmt(a.referencia)} → ${fmt(a.atual)})`
    : `Faltas subiram ${fmt(a.variacao)} p.p. no ${a.periodo}º período (${fmt(a.referencia)}% → ${fmt(a.atual)}%)`;
}

/**
 * Compara cada período com a média dos anteriores. Queda de nota: nota do período (sem
 * recuperação, que mascara o desempenho) pelo menos `quedaBruscaLimiar` abaixo da média das
 * anteriores. Salto de faltas: percentual de faltas `saltoFaltasPp` pontos acima da média anterior.
 */
export function detectarQuedas(lancamentos: readonly Lancamento[], params: Parametros): AlertaQueda[] {
  const ordenados = [...lancamentos].sort((a, b) => a.periodo - b.periodo);
  const alertas: AlertaQueda[] = [];
  ordenados.forEach((atual, i) => {
    const anteriores = ordenados.slice(0, i);
    if (atual.nota !== null) {
      const ref = media(anteriores.map((lc) => lc.nota));
      if (ref !== null && ge(ref - atual.nota, params.quedaBruscaLimiar)) {
        alertas.push({ tipo: "nota", periodo: atual.periodo, referencia: ref, atual: atual.nota, variacao: atual.nota - ref });
      }
    }
    const pct = percentualFaltas(atual.faltas, atual.aulasDadas);
    if (pct !== null) {
      const ref = media(anteriores.map((lc) => percentualFaltas(lc.faltas, lc.aulasDadas)));
      if (ref !== null && ge(pct - ref, params.saltoFaltasPp)) {
        alertas.push({ tipo: "faltas", periodo: atual.periodo, referencia: ref, atual: pct, variacao: pct - ref });
      }
    }
  });
  return alertas;
}

// --------------------------------------------------------------------- mapa de calor
export interface CelulaMapa {
  media: number | null; // média das médias dos alunos
  alunosAvaliados: number;
  abaixoMedia: number;
  percentualAbaixo: number | null;
  frequenciaMedia: number | null;
}

export function celulaMapa(
  mediasAlunos: readonly (number | null)[],
  frequenciasAlunos: readonly (number | null)[],
  params: Parametros,
): CelulaMapa {
  const avaliadas = mediasAlunos.filter((m): m is number => m !== null);
  const abaixo = avaliadas.filter((m) => mediaAbaixo(m, params)).length;
  return {
    media: media(avaliadas),
    alunosAvaliados: avaliadas.length,
    abaixoMedia: abaixo,
    percentualAbaixo: avaliadas.length ? (abaixo * 100) / avaliadas.length : null,
    frequenciaMedia: media(frequenciasAlunos),
  };
}

// ------------------------------------------------------------------------ simulador
export interface Simulacao {
  notasConsideradas: Record<number, number>; // período → nota lançada (efetiva) ou hipotética
  periodosHipoteticos: number[];
  periodosRestantes: number[]; // sem nota nem hipótese
  mediaAtual: number | null; // só notas lançadas
  notaNecessariaRestantes: number | null; // nota mínima em cada período restante
  mediaProjetada: number | null; // restantes repetindo a média atual
  notaNecessariaFinal: number | null; // na prova final, se a média projetada não bastar
  situacao: SituacaoSimulacao;
  mensagem: string;
  detalhes: string[];
}

/** Média final = peso × média anual + (1 − peso) × prova final ≥ média mínima final. */
function notaFinalNecessaria(mediaAnual: number, params: Parametros): number {
  const w = params.pesoMediaAnual;
  return Math.max(0, teto((params.mediaMinimaFinal - w * mediaAnual) / (1 - w)));
}

/** "Quanto falta para passar?" - nota mínima nos períodos restantes e na prova final. */
export function simular(
  lancamentos: readonly Lancamento[],
  params: Parametros,
  hipoteticas: Readonly<Record<number, number>> = {},
): Simulacao {
  const n = params.numeroPeriodos;
  const maximo = params.notaMaxima;
  const lancadas: Record<number, number> = {};
  for (const lc of lancamentos) {
    const e = efetiva(lc);
    if (e !== null && lc.periodo >= 1 && lc.periodo <= n) lancadas[lc.periodo] = e;
  }
  const hipoteses: Record<number, number> = {};
  for (const [chave, nota] of Object.entries(hipoteticas)) {
    const periodo = Number(chave);
    if (!(nota >= 0 && nota <= maximo)) throw new Error(`Nota hipotética fora da escala: ${nota}`);
    if (periodo >= 1 && periodo <= n && !(periodo in lancadas)) hipoteses[periodo] = nota;
  }

  const consideradas: Record<number, number> = { ...lancadas, ...hipoteses };
  const periodosHipoteticos = Object.keys(hipoteses).map(Number);
  const restantes = Array.from({ length: n }, (_, i) => i + 1).filter((p) => !(p in consideradas));
  const mediaAtual = media(Object.values(lancadas));
  const soma = Object.values(consideradas).reduce((s, v) => s + v, 0);
  const alvo = params.mediaMinima * n;
  const k = restantes.length;
  const base = { notasConsideradas: consideradas, periodosHipoteticos, periodosRestantes: restantes, mediaAtual };

  if (k === 0) {
    const mediaAnual = soma / n;
    if (ge(mediaAnual, params.mediaMinima)) {
      return {
        ...base,
        notaNecessariaRestantes: null,
        mediaProjetada: mediaAnual,
        notaNecessariaFinal: null,
        situacao: "aprovado",
        mensagem: `Média anual ${fmt(mediaAnual)}: aprovado na disciplina.`,
        detalhes: [],
      };
    }
    const final = notaFinalNecessaria(mediaAnual, params);
    const depende = final <= maximo + EPS;
    return {
      ...base,
      notaNecessariaRestantes: null,
      mediaProjetada: mediaAnual,
      notaNecessariaFinal: final,
      situacao: depende ? "depende_da_final" : "reprovado",
      mensagem: depende
        ? `Média anual ${fmt(mediaAnual)}: precisa de ${fmt(final)} na prova final.`
        : `Média anual ${fmt(mediaAnual)}: nem com 10 na prova final atinge a mínima.`,
      detalhes: [],
    };
  }

  const necessaria = (alvo - soma) / k;
  const baseProjecao = media(Object.values(consideradas));
  const mediaProjetada = baseProjecao === null ? null : (soma + baseProjecao * k) / n;
  let finalProjetada: number | null = null;
  if (mediaProjetada !== null && lt(mediaProjetada, params.mediaMinima)) finalProjetada = notaFinalNecessaria(mediaProjetada, params);
  const rotulo = restantes.map((p) => `${p}º`).join(", ");

  if (necessaria <= EPS) {
    return {
      ...base,
      notaNecessariaRestantes: 0,
      mediaProjetada,
      notaNecessariaFinal: null,
      situacao: "aprovado",
      mensagem: "A média anual mínima já está garantida, qualquer que seja a nota restante.",
      detalhes: [],
    };
  }
  if (necessaria <= maximo + EPS) {
    const nota = teto(necessaria);
    const detalhes: string[] = [];
    if (mediaProjetada !== null) detalhes.push(`Mantendo a média atual, a média anual projetada é ${fmt(mediaProjetada)}.`);
    if (finalProjetada !== null && finalProjetada > maximo + EPS) {
      detalhes.push("Nesse ritmo, nem a prova final seria suficiente.");
      finalProjetada = null;
    } else if (finalProjetada !== null) {
      detalhes.push(`Nesse ritmo, precisará de ${fmt(finalProjetada)} na prova final.`);
    }
    return {
      ...base,
      notaNecessariaRestantes: nota,
      mediaProjetada,
      notaNecessariaFinal: finalProjetada,
      situacao: "possivel",
      mensagem: `Precisa de pelo menos ${fmt(nota)} em cada período restante (${rotulo}).`,
      detalhes,
    };
  }

  const mediaMaxima = (soma + maximo * k) / n;
  const final = notaFinalNecessaria(mediaMaxima, params);
  if (final <= maximo + EPS) {
    return {
      ...base,
      notaNecessariaRestantes: null,
      mediaProjetada,
      notaNecessariaFinal: final,
      situacao: "depende_da_final",
      mensagem:
        `Mesmo com 10 nos períodos restantes (${rotulo}), a média anual seria ${fmt(mediaMaxima)}: ` +
        `dependerá da prova final (mínimo ${fmt(final)} nesse cenário).`,
      detalhes: [],
    };
  }
  return {
    ...base,
    notaNecessariaRestantes: null,
    mediaProjetada,
    notaNecessariaFinal: null,
    situacao: "reprovado",
    mensagem: "Não é mais possível atingir a média mínima, nem com a prova final.",
    detalhes: [],
  };
}
