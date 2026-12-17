// Textos pedagógicos gerados a partir da análise: frases curtas, sem jargão, sem ranking e
// sem gênero gramatical presumido ("estudante"). Mesmos dados ⇒ mesmo texto.

import { primeiroNome, type Periodo } from "../dados/modelo";
import { fmt, type Parametros } from "./motor";
import { LIMIAR_FALTAS_RESTANTES, LIMIAR_VARIACAO, type AnaliseAluno, type AnaliseTurma, type DisciplinaDoAluno } from "./turma";

const EPS = 1e-9;

export const nota = (v: number) => fmt(v);
export const pct = (v: number) => `${fmt(v)}%`;
/** Limites (critérios) sem casa decimal quando são inteiros: "75%", mas "77,5%". */
export const pctLimite = (v: number) => (Number.isInteger(v) ? `${v}%` : pct(v));

/** "1,5 ponto", "2,0 pontos" (singular abaixo de 2). */
export function pontos(v: number): string {
  const arredondado = Math.round(Math.abs(v) * 10) / 10;
  return `${fmt(arredondado)} ${arredondado < 2 ? "ponto" : "pontos"}`;
}

export function plural(n: number, singular: string, pluralForma: string): string {
  return `${n} ${n === 1 ? singular : pluralForma}`;
}

/** "a", "a e b", "a, b e c". */
export function listaPt(itens: readonly string[]): string {
  if (itens.length <= 1) return itens[0] ?? "";
  return `${itens.slice(0, -1).join(", ")} e ${itens.at(-1)}`;
}

/** "3º Bimestre" → "3º bimestre" (para o meio da frase). */
export function periodoMin(p: Pick<Periodo, "nome">): string {
  return p.nome.toLowerCase();
}

/** "3º Bimestre" → "3º" (quando o tipo de período já foi dito na frase). */
function periodoCurto(p: Pick<Periodo, "nome">): string {
  return /^\d+\s*[ºª°]/.exec(p.nome)?.[0].replace(/\s+/g, "") ?? periodoMin(p);
}

const abaixoDaMinima = (d: DisciplinaDoAluno, params: Parametros) => d.resumo.media !== null && d.resumo.media < params.mediaMinima - EPS;
const noLimite = (d: DisciplinaDoAluno, params: Parametros) =>
  d.resumo.media !== null && !abaixoDaMinima(d, params) && d.resumo.media < params.mediaMinima + params.margemLimitrofe - EPS;
const porMedia = (a: DisciplinaDoAluno, b: DisciplinaDoAluno) => (a.resumo.media ?? 0) - (b.resumo.media ?? 0);

function aulas(n: number): string {
  return n <= 0 ? "nenhuma aula" : plural(n, "aula", "aulas");
}

// ------------------------------------------------------------------ aluno
export function narrativaAluno(a: AnaliseAluno, t: AnaliseTurma, params: Parametros): string[] {
  const nome = primeiroNome(a.aluno);
  const r = a.resumo;
  const ult = t.ultimoPeriodo;
  const paragrafos: string[] = [];

  // 1. Situação geral
  if (r.mediaGeral === null) {
    paragrafos.push(`${nome} ainda não tem notas lançadas neste ano.`);
  } else {
    const quando = ult ? (ult.encerrado ? `terminou o ${periodoMin(ult)}` : `está no ${periodoMin(ult)}`) : "está";
    let s = `${nome} ${quando} com média geral ${nota(r.mediaGeral)}`;
    if (r.mediaGeral < params.mediaMinima + params.margemLimitrofe - EPS) s += ` (a mínima é ${nota(params.mediaMinima)})`;
    if (r.frequenciaGeral !== null) s += ` e frequência de ${pct(r.frequenciaGeral)}`;
    s += ".";
    if (t.mediaGeral !== null) {
      const dif = r.mediaGeral - t.mediaGeral;
      s +=
        Math.abs(dif) < 0.3
          ? ` Está na média da turma (${nota(t.mediaGeral)}).`
          : ` Está ${dif > 0 ? "acima" : "abaixo"} da média da turma (${nota(t.mediaGeral)}).`;
    }
    paragrafos.push(s);
  }

  // 2. Evolução período a período
  const comMedia = a.evolucao.filter((e) => e.mediaAluno !== null);
  if (comMedia.length >= 2) {
    const partes = comMedia.map((e, i) => `${nota(e.mediaAluno as number)} no ${i === 0 ? periodoMin(e) : periodoCurto(e)}`);
    let s = `A média geral foi de ${listaPt(partes)}`;
    const v = a.variacaoRecente;
    if (v !== null && v <= -LIMIAR_VARIACAO + EPS) s += ` — caiu ${pontos(v)} no último período`;
    else if (v !== null && v >= LIMIAR_VARIACAO - EPS) s += ` — subiu ${pontos(v)} no último período`;
    else if (v !== null) {
      // Sem salto no último período, mas a direção constante também conta para o conselho.
      const valores = comMedia.map((e) => Math.round((e.mediaAluno as number) * 10) / 10);
      const passos = valores.slice(1).map((x, i) => x - (valores[i] as number));
      if (valores.length >= 3 && passos.every((d) => d < 0)) s += " — vem caindo a cada período";
      else if (valores.length >= 3 && passos.every((d) => d > 0)) s += " — vem subindo a cada período";
      else s += " — sem grande mudança no último período";
    }
    paragrafos.push(`${s}.`);
  }

  // 3. Disciplinas abaixo da média
  const abaixo = a.disciplinas.filter((d) => abaixoDaMinima(d, params)).sort(porMedia);
  if (abaixo.length) {
    paragrafos.push(
      `Está abaixo da média em ${plural(abaixo.length, "disciplina", "disciplinas")}: ` +
        `${listaPt(abaixo.map((d) => `${d.nome} (${nota(d.resumo.media as number)})`))}.`,
    );
  } else if (r.mediaGeral !== null) {
    paragrafos.push("Está com média igual ou acima da mínima em todas as disciplinas com nota.");
  }

  // 4. Frequência e faltas
  const freq: string[] = [];
  if (r.frequenciaGeral !== null && r.frequenciaGeral < params.frequenciaMinima - EPS) {
    freq.push(
      `A frequência geral (${pct(r.frequenciaGeral)}) está abaixo da mínima de ${pctLimite(params.frequenciaMinima)}: as faltas, por si só, já podem levar à reprovação.`,
    );
  }
  const ultrapassou = a.disciplinas.filter((d) => d.resumo.faltasRestantes !== null && d.resumo.faltasRestantes < 0);
  if (ultrapassou.length) freq.push(`Já ultrapassou o limite de faltas do ano em ${listaPt(ultrapassou.map((d) => d.nome))}.`);
  const perto = a.disciplinas
    .filter((d) => d.resumo.faltasRestantes !== null && d.resumo.faltasRestantes >= 0 && d.resumo.faltasRestantes <= LIMIAR_FALTAS_RESTANTES)
    .sort((x, y) => (x.resumo.faltasRestantes ?? 0) - (y.resumo.faltasRestantes ?? 0));
  if (perto.length) {
    freq.push(`Até o fim do ano, pode faltar no máximo ${listaPt(perto.map((d) => `${aulas(d.resumo.faltasRestantes ?? 0)} em ${d.nome}`))}.`);
  }
  const saltos = a.quedasRecentes.filter((q) => q.alerta.tipo === "faltas");
  if (saltos.length && ult) {
    freq.push(
      `As faltas aumentaram de repente no ${periodoMin(ult)} em ${plural(saltos.length, "disciplina", "disciplinas")} — pode ser sinal de afastamento da escola.`,
    );
  }
  if (freq.length) paragrafos.push(freq.join(" "));

  // 5. Quanto precisa para alcançar a média
  const meta = textoMeta(abaixo, t);
  if (meta) paragrafos.push(meta);
  return paragrafos;
}

function quando(t: AnaliseTurma, restantes: readonly number[]): string {
  const nomes = t.periodos.filter((p) => restantes.includes(p.ordem));
  if (nomes.length === 1 && nomes[0]) return `no ${periodoMin(nomes[0])}`;
  return `em cada período que falta (${listaPt(nomes.map(periodoCurto))})`;
}

function textoMeta(abaixo: readonly DisciplinaDoAluno[], t: AnaliseTurma): string | null {
  if (!abaixo.length) return null;
  const possiveis = abaixo.filter((d) => d.simulacao.situacao === "possivel" && d.simulacao.notaNecessariaRestantes !== null);
  const dependem = abaixo.filter((d) => d.simulacao.situacao === "depende_da_final");
  const semChance = abaixo.filter((d) => d.simulacao.situacao === "reprovado");
  const frases: string[] = [];
  if (possiveis.length) {
    const restantes = possiveis[0]?.simulacao.periodosRestantes ?? [];
    frases.push(
      `Para alcançar a média mínima no ano, precisa de pelo menos ` +
        `${listaPt(possiveis.map((d) => `${nota(d.simulacao.notaNecessariaRestantes as number)} em ${d.nome}`))} ${quando(t, restantes)}.`,
    );
  }
  if (dependem.length) {
    const restantes = dependem[0]?.simulacao.periodosRestantes ?? [];
    const comDez = restantes.length ? `, mesmo com 10 ${quando(t, restantes)},` : "";
    frases.push(`Em ${listaPt(dependem.map((d) => d.nome))}${comDez} vai depender da prova final.`);
  }
  if (semChance.length) frases.push(`Em ${listaPt(semChance.map((d) => d.nome))}, nem a prova final permite mais alcançar a média.`);
  return frases.join(" ") || null;
}

export function pontosFortes(a: AnaliseAluno, t: AnaliseTurma, params: Parametros): string[] {
  const itens: string[] = [];
  const comMedia = a.disciplinas.filter((d) => d.resumo.media !== null).sort((x, y) => porMedia(y, x));
  const acimaDaTurma = (d: DisciplinaDoAluno) => d.mediaTurma !== null && (d.resumo.media ?? 0) - d.mediaTurma >= 0.5;
  const destaque = comMedia.filter((d) => (d.resumo.media ?? 0) >= Math.max(8, params.mediaMinima + 2) - EPS).slice(0, 3);
  const escolhidas = destaque.length
    ? destaque
    : comMedia.filter((d) => !abaixoDaMinima(d, params) && acimaDaTurma(d)).slice(0, 2);
  for (const d of escolhidas) {
    itens.push(
      `${d.nome}: média ${nota(d.resumo.media as number)}${acimaDaTurma(d) ? `, acima da turma (${nota(d.mediaTurma as number)})` : ""}.`,
    );
  }
  const f = a.resumo.frequenciaGeral;
  if (f !== null && f >= 95 - EPS) itens.push(`Frequência de ${pct(f)}: presença constante.`);
  if (a.variacaoRecente !== null && a.variacaoRecente >= LIMIAR_VARIACAO - EPS && t.ultimoPeriodo) {
    itens.push(`Subiu ${pontos(a.variacaoRecente)} na média do ${periodoMin(t.ultimoPeriodo)}.`);
  }
  const melhor = comMedia[0];
  if (!itens.length && melhor) {
    itens.push(`Melhor resultado em ${melhor.nome} (média ${nota(melhor.resumo.media as number)}): um ponto de partida para as demais.`);
  }
  return itens;
}

/** Acima disto, disciplinas na mesma situação viram um item só nos pontos de atenção. */
const AGRUPAR_A_PARTIR = 3;

export function pontosAtencao(a: AnaliseAluno, t: AnaliseTurma, params: Parametros): string[] {
  const itens: string[] = [];
  // Com muitas disciplinas na mesma situação, um item só (a lista precisa caber numa conversa).
  const abaixo = a.disciplinas.filter((x) => abaixoDaMinima(x, params)).sort(porMedia);
  if (abaixo.length > AGRUPAR_A_PARTIR) {
    itens.push(
      `Abaixo da média mínima (${nota(params.mediaMinima)}) em ${abaixo.length} disciplinas: ` +
        `${listaPt(abaixo.map((d) => `${d.nome} (${nota(d.resumo.media as number)})`))}.`,
    );
  } else {
    for (const d of abaixo) itens.push(`${d.nome}: média ${nota(d.resumo.media as number)}, abaixo da mínima (${nota(params.mediaMinima)}).`);
  }
  for (const d of a.disciplinas.filter((x) => noLimite(x, params)).sort(porMedia)) {
    itens.push(`${d.nome}: média ${nota(d.resumo.media as number)}, no limite.`);
  }
  const f = a.resumo.frequenciaGeral;
  if (f !== null && f < params.frequenciaMinima - EPS) itens.push(`Frequência geral de ${pct(f)}, abaixo da mínima (${pctLimite(params.frequenciaMinima)}).`);
  else if (f !== null && f < params.frequenciaAlerta - EPS) itens.push(`Frequência geral de ${pct(f)}, perto do limite.`);
  const ultrapassou = a.disciplinas.filter((d) => d.resumo.faltasRestantes !== null && d.resumo.faltasRestantes < 0);
  const faltasDe = (d: DisciplinaDoAluno) => `${d.resumo.faltas} de ${d.resumo.limiteFaltas}`;
  if (ultrapassou.length > AGRUPAR_A_PARTIR) {
    itens.push(
      `Limite de faltas do ano ultrapassado em ${ultrapassou.length} disciplinas (faltas de limite): ` +
        `${listaPt(ultrapassou.map((d) => `${d.nome} (${faltasDe(d)})`))}.`,
    );
  } else {
    for (const d of ultrapassou) itens.push(`${d.nome}: limite de faltas do ano ultrapassado (${faltasDe(d)}).`);
  }
  const baixaFrequencia = a.disciplinas.filter(
    (d) => !ultrapassou.includes(d) && d.resumo.frequencia !== null && d.resumo.frequencia < params.frequenciaMinima - EPS,
  );
  if (baixaFrequencia.length > AGRUPAR_A_PARTIR) {
    itens.push(
      `Frequência abaixo da mínima em ${baixaFrequencia.length} disciplinas: ` +
        `${listaPt(baixaFrequencia.map((d) => `${d.nome} (${pct(d.resumo.frequencia as number)})`))}.`,
    );
  } else {
    for (const d of baixaFrequencia) itens.push(`${d.nome}: frequência de ${pct(d.resumo.frequencia as number)}, abaixo da mínima.`);
  }
  const ult = t.ultimoPeriodo;
  for (const q of a.quedasRecentes.filter((x) => x.alerta.tipo === "nota")) {
    itens.push(
      `${q.disciplina}: queda de ${pontos(q.alerta.variacao)} no ${ult ? periodoMin(ult) : "último período"} (${nota(q.alerta.referencia)} → ${nota(q.alerta.atual)}).`,
    );
  }
  const saltos = a.quedasRecentes.filter((x) => x.alerta.tipo === "faltas").map((x) => x.disciplina);
  if (saltos.length) itens.push(`Faltas aumentaram de repente em ${listaPt(saltos)}.`);
  return itens;
}

export function sugestoes(a: AnaliseAluno, t: AnaliseTurma, params: Parametros): string[] {
  const nome = primeiroNome(a.aluno);
  const r = a.resumo;
  const itens: string[] = [];
  const abaixo = a.disciplinas.filter((d) => abaixoDaMinima(d, params)).sort(porMedia);
  const nomes = (lista: readonly DisciplinaDoAluno[]) =>
    lista.length <= 4 ? listaPt(lista.map((d) => d.nome)) : `${lista.slice(0, 3).map((d) => d.nome).join(", ")} e mais ${lista.length - 3} disciplinas`;

  if (r.quadrante === "risco_infrequencia") {
    itens.push(
      `Busca ativa: conversar com ${nome} e com a família sobre as faltas antes de pensar em reforço de conteúdo — sem presença, o reforço não chega.`,
    );
  } else if (r.quadrante === "atencao_frequencia" && r.frequenciaGeral !== null) {
    itens.push(`Conversar sobre as faltas: as notas vão bem, mas a frequência de ${pct(r.frequenciaGeral)} pode levar à reprovação por falta.`);
  } else if (r.quadrante === "dificuldade_aprendizagem" && abaixo.length) {
    itens.push(`Reforço ou recuperação paralela em ${nomes(abaixo)}: ${nome} vem às aulas, então a dificuldade parece ser de aprendizagem.`);
  }

  const quedasNota = a.quedasRecentes.filter((q) => q.alerta.tipo === "nota");
  if (quedasNota.length && t.ultimoPeriodo) {
    const faltasSubiram = a.quedasRecentes.some((q) => q.alerta.tipo === "faltas");
    itens.push(
      `Conversa individual para entender o que mudou no ${periodoMin(t.ultimoPeriodo)}: as notas caíram em ` +
        `${plural(new Set(quedasNota.map((q) => q.disciplina)).size, "disciplina", "disciplinas")}${faltasSubiram ? " e as faltas aumentaram" : ""}.`,
    );
  }

  const perto = a.disciplinas.filter(
    (d) => d.resumo.faltasRestantes !== null && d.resumo.faltasRestantes >= 0 && d.resumo.faltasRestantes <= LIMIAR_FALTAS_RESTANTES,
  );
  if (perto.length) itens.push(`Acompanhar a frequência em ${nomes(perto)}: restam poucas faltas possíveis até o fim do ano.`);

  const possiveis = abaixo.filter((d) => d.simulacao.situacao === "possivel" && d.simulacao.notaNecessariaRestantes !== null);
  if (possiveis.length && t.proximoPeriodo) {
    itens.push(
      `Combinar metas para o ${periodoMin(t.proximoPeriodo)}: ` +
        `${listaPt(possiveis.map((d) => `${d.nome} ≥ ${nota(d.simulacao.notaNecessariaRestantes as number)}`))}.`,
    );
  }
  const dependem = abaixo.filter((d) => d.simulacao.situacao === "depende_da_final");
  if (dependem.length) itens.push(`Preparar desde já para a prova final em ${nomes(dependem)}.`);

  const limitrofes = a.disciplinas.filter((d) => noLimite(d, params));
  if (limitrofes.length) itens.push(`Acompanhamento próximo em ${nomes(limitrofes)}: a média está no limite.`);

  if (a.grupo === "caminho") {
    const melhor = [...a.disciplinas].filter((d) => d.resumo.media !== null).sort((x, y) => porMedia(y, x))[0];
    if (r.mediaGeral !== null && r.mediaGeral >= 8.5 - EPS && melhor) {
      itens.push(`Reconhecer o bom desempenho; ${nome} pode apoiar colegas em atividades de monitoria em ${melhor.nome}.`);
    } else {
      itens.push("Reconhecer o progresso e incentivar a manter o ritmo.");
    }
  }
  if (!itens.length) itens.push("Manter o acompanhamento regular.");
  return itens;
}

// ------------------------------------------------------------------ turma
export function narrativaTurma(t: AnaliseTurma, params: Parametros): string[] {
  const n = t.alunos.length;
  const paragrafos: string[] = [];
  const outros = t.inativos.length
    ? ` (${plural(t.inativos.length, "estudante", "estudantes")} com outra situação, como transferência, ${t.inativos.length === 1 ? "fica" : "ficam"} fora desta análise)`
    : "";
  paragrafos.push(`${t.turma.nome} tem ${plural(n, "estudante", "estudantes")} com matrícula ativa${outros}.`);

  const g = t.grupos;
  const ult = t.ultimoPeriodo;
  if (ult) {
    const momento = ult.encerrado ? `Ao fim do ${periodoMin(ult)}` : `No ${periodoMin(ult)}`;
    // Grupos vazios ficam de fora ("0 estão em atenção" soa estranho numa reunião).
    const estar = (n: number) => (n === 1 ? "está" : "estão");
    const partes: string[] = [];
    if (g.apoio.length) partes.push(`${g.apoio.length} ${g.apoio.length === 1 ? "precisa" : "precisam"} de apoio`);
    if (g.atencao.length) partes.push(`${g.atencao.length} ${estar(g.atencao.length)} em atenção`);
    if (g.caminho.length) {
      // "… 4 estão em atenção e 6 no caminho certo": o verbo só se repete quando não há grupo de atenção.
      partes.push(`${g.caminho.length}${g.atencao.length ? "" : ` ${estar(g.caminho.length)}`} no caminho certo`);
    }
    if (partes.length) paragrafos.push(`${momento}: ${listaPt(partes)}.`);
  }

  if (t.mediaGeral !== null) {
    let s = `A média geral da turma é ${nota(t.mediaGeral)}`;
    s += t.frequenciaGeral !== null ? ` e a frequência média é ${pct(t.frequenciaGeral)}.` : ".";
    const comMedia = t.evolucao.filter((e) => e.media !== null);
    const primeiro = comMedia[0];
    const ultimo = comMedia.at(-1);
    if (primeiro && ultimo && comMedia.length >= 2) {
      const dif = (ultimo.media as number) - (primeiro.media as number);
      s +=
        Math.abs(dif) < 0.3
          ? ` A média se manteve em torno de ${nota(ultimo.media as number)} ao longo dos períodos.`
          : ` A média passou de ${nota(primeiro.media as number)} no ${periodoMin(primeiro)} para ${nota(ultimo.media as number)} no ${periodoMin(ultimo)}.`;
    }
    paragrafos.push(s);
  }

  const coletivas = t.disciplinas.filter((d) => d.dificuldadeColetiva);
  if (coletivas.length) {
    paragrafos.push(
      `Em ${listaPt(coletivas.map((d) => `${d.nome} (${d.celula.abaixoMedia} de ${d.celula.alunosAvaliados} abaixo da média)`))}, ` +
        "muitos estudantes estão abaixo da média ao mesmo tempo — vale olhar para a turma como um todo (ritmo, metodologia, avaliações), não só para cada estudante.",
    );
  } else {
    const pior = t.disciplinas[0];
    paragrafos.push(
      pior && pior.celula.abaixoMedia > 0
        ? `A disciplina com mais estudantes abaixo da média é ${pior.nome} (${pior.celula.abaixoMedia} de ${pior.celula.alunosAvaliados}).`
        : "Nenhum estudante está abaixo da média em nenhuma disciplina.",
    );
  }

  const f = t.frequencia;
  paragrafos.push(
    t.frequenciaGeral === null
      ? "A frequência não está disponível nos dados lidos do SIGE, então não entra nesta análise."
      : f.abaixo.length
        ? `${plural(f.abaixo.length, "estudante está", "estudantes estão")} com frequência geral abaixo de ${pctLimite(params.frequenciaMinima)}` +
          (f.alerta.length ? ` e ${f.alerta.length} ${f.alerta.length === 1 ? "está" : "estão"} perto do limite.` : ".")
        : f.alerta.length
          ? `Ninguém está abaixo da frequência mínima, mas ${plural(f.alerta.length, "estudante está", "estudantes estão")} perto do limite.`
          : "Nenhum estudante está com frequência geral abaixo da mínima ou perto dela.",
  );

  if (ult && t.periodoAnterior) {
    const quando = `Do ${periodoCurto(t.periodoAnterior)} para o ${periodoMin(ult)}`;
    const quanto = `${pontos(LIMIAR_VARIACAO)} ou mais na média geral`;
    const cairam = t.cairam.length;
    const subiram = t.melhoraram.length;
    paragrafos.push(
      !cairam && !subiram
        ? `${quando}, ninguém teve variação de ${quanto}.`
        : `${quando}, ${cairam ? plural(cairam, "estudante teve", "estudantes tiveram") : "ninguém teve"} queda de ${quanto} e ` +
            `${subiram ? `${subiram} ${subiram === 1 ? "subiu" : "subiram"}` : "ninguém subiu"} o mesmo tanto.`,
    );
  }
  return paragrafos;
}

/** Motivo de uma linha só, ao lado do nome nas listas de grupos. */
export function motivoCurto(a: AnaliseAluno, params: Parametros): string {
  const r = a.resumo;
  const abaixo = a.disciplinas.filter((d) => abaixoDaMinima(d, params)).sort(porMedia);
  const resumirLista = (lista: readonly DisciplinaDoAluno[]) =>
    `${lista.slice(0, 2).map((d) => d.nome).join(", ")}${lista.length > 2 ? ` e mais ${lista.length - 2}` : ""}`;
  if (a.grupo === "apoio") {
    const partes: string[] = [];
    if (r.frequenciaGeral !== null && r.frequenciaGeral < params.frequenciaMinima - EPS) partes.push(`frequência ${pct(r.frequenciaGeral)}`);
    if (abaixo.length) partes.push(`abaixo da média em ${resumirLista(abaixo)}`);
    const ultrapassou = a.disciplinas.filter((d) => d.resumo.faltasRestantes !== null && d.resumo.faltasRestantes < 0);
    if (!partes.length && ultrapassou.length) partes.push(`limite de faltas em ${resumirLista(ultrapassou)}`);
    if (!partes.length) {
      const baixaFreq = a.disciplinas.filter((d) => d.resumo.frequencia !== null && d.resumo.frequencia < params.frequenciaMinima - EPS);
      if (baixaFreq.length) partes.push(`frequência baixa em ${resumirLista(baixaFreq)}`);
    }
    const texto = partes.join("; ") || r.motivos[0] || "";
    return texto.charAt(0).toUpperCase() + texto.slice(1);
  }
  if (a.grupo === "atencao") {
    const quedas = [...new Set(a.quedasRecentes.filter((q) => q.alerta.tipo === "nota").map((q) => q.disciplina))];
    if (quedas.length) return `Queda recente em ${quedas.slice(0, 2).join(", ")}${quedas.length > 2 ? ` e mais ${quedas.length - 2}` : ""}`;
    const limitrofes = a.disciplinas.filter((d) => noLimite(d, params));
    if (limitrofes.length) return `No limite em ${resumirLista(limitrofes)}`;
    if (r.frequenciaGeral !== null && r.frequenciaGeral < params.frequenciaAlerta - EPS) return `Frequência ${pct(r.frequenciaGeral)}`;
    const baixaFreq = a.disciplinas.filter((d) => d.resumo.frequencia !== null && d.resumo.frequencia < params.frequenciaAlerta - EPS);
    if (baixaFreq.length) return `Frequência perto do limite em ${resumirLista(baixaFreq)}`;
    return r.motivos[0] ?? "";
  }
  return r.mediaGeral === null ? "" : `Média ${nota(r.mediaGeral)}${r.frequenciaGeral !== null ? ` · frequência ${pct(r.frequenciaGeral)}` : ""}`;
}
