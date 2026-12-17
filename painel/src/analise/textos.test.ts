import { describe, expect, it } from "vitest";

import { gerarExemplo } from "../dados/exemplo";
import type { Aluno, Periodo, Registro, Turma } from "../dados/modelo";
import { PARAMETROS_PADRAO as P } from "./motor";
import { listaPt, motivoCurto, narrativaAluno, narrativaTurma, plural, pontos, pontosAtencao, pontosFortes, sugestoes } from "./textos";
import { GRUPOS, analisarTurma, compararSituacao, type AnaliseAluno } from "./turma";

const PERIODOS: Periodo[] = [1, 2, 3, 4].map((o) => ({ ordem: o, nome: `${o}º Bimestre`, encerrado: o <= 3 }));

function aluno(matricula: string, nome: string, ativo = true): Aluno {
  return { matricula, nome, nomeSocial: null, numeroChamada: null, ativo, situacao: ativo ? "Ativa" : "Transferida" };
}

/** notas por disciplina nos períodos 1–3; 20 aulas por período, `faltas` em cada. */
function registros(matricula: string, notas: Record<string, (number | null)[]>, faltas = 2): Registro[] {
  return Object.entries(notas).flatMap(([disciplina, lista]) =>
    lista.map((nota, i) => ({
      matricula,
      disciplina,
      periodo: i + 1,
      nota,
      recuperacao: null,
      faltas,
      aulasDadas: 20,
      aulasPrevistas: 20,
    })),
  );
}

const TURMA: Turma = {
  codigo: "T1",
  nome: "1º Ano A",
  serie: null,
  turno: null,
  curso: null,
  disciplinas: [
    { codigo: "LP", nome: "Língua Portuguesa", area: null, professor: null, cargaHorariaAnual: 80 },
    { codigo: "MAT", nome: "Matemática", area: null, professor: null, cargaHorariaAnual: 80 },
  ],
  alunos: [aluno("1", "Breno Silva Costa"), aluno("2", "Ana Lima Rocha"), aluno("3", "Caio Souza Brito"), aluno("4", "Davi Transferido", false)],
  registros: [
    ...registros("1", { LP: [5, 4, 3], MAT: [4.5, 4, 2.9] }),
    ...registros("2", { LP: [9, 9, 9.5], MAT: [8.5, 9, 9] }, 0),
    ...registros("3", { LP: [8, 8, 5], MAT: [7.5, 8, 5.5] }),
    ...registros("4", { LP: [7], MAT: [7] }),
  ],
  avisos: [],
};

const t = analisarTurma(TURMA, PERIODOS, P);
const porNome = (nome: string): AnaliseAluno => {
  const a = t.alunos.find((x) => x.nome.startsWith(nome));
  if (!a) throw new Error(nome);
  return a;
};
const breno = porNome("Breno");
const ana = porNome("Ana");
const caio = porNome("Caio");

describe("utilitários de texto", () => {
  it("formatam em português", () => {
    expect(listaPt([])).toBe("");
    expect(listaPt(["a"])).toBe("a");
    expect(listaPt(["a", "b", "c"])).toBe("a, b e c");
    expect(plural(1, "aula", "aulas")).toBe("1 aula");
    expect(plural(3, "aula", "aulas")).toBe("3 aulas");
    expect(pontos(-1.5)).toBe("1,5 ponto");
    expect(pontos(2)).toBe("2,0 pontos");
    expect(pontos(1.96)).toBe("2,0 pontos");
  });
});

describe("análise da turma", () => {
  it("separa ativos, inativos e períodos", () => {
    expect(t.alunos.map((a) => a.nome)).toEqual(["Ana Lima Rocha", "Breno Silva Costa", "Caio Souza Brito"]);
    expect(t.inativos.map((a) => a.nome)).toEqual(["Davi Transferido"]);
    expect(t.ultimoPeriodo?.ordem).toBe(3);
    expect(t.periodoAnterior?.ordem).toBe(2);
    expect(t.proximoPeriodo?.ordem).toBe(4);
  });

  it("forma os grupos sem ranking", () => {
    expect(t.grupos.apoio).toEqual([breno]);
    expect(t.grupos.atencao).toEqual([caio]); // notas boas, mas queda brusca no 3º
    expect(t.grupos.caminho).toEqual([ana]);
    expect(caio.resumo.semaforo).toBe("verde");
    expect(caio.quedasRecentes.map((q) => q.disciplina)).toEqual(["Língua Portuguesa", "Matemática"]);
  });

  it("monta o ranking da pior para a melhor situação", () => {
    expect(t.ranking).toEqual([breno, caio, ana]); // inativos ficam de fora
  });

  it("desempata o ranking pelos critérios, nesta ordem", () => {
    const variante = (base: AnaliseAluno, nome: string, resumo: Partial<AnaliseAluno["resumo"]>, grupo = base.grupo): AnaliseAluno => ({
      ...base,
      nome,
      grupo,
      resumo: { ...base.resumo, ...resumo },
    });
    const ordem = (...lista: AnaliseAluno[]) => [...lista].sort((a, b) => compararSituacao(a, b, P)).map((a) => a.nome);
    const base = { mediaGeral: 5, frequenciaGeral: 90, disciplinasVermelho: 1, disciplinasAmarelo: 0 };
    // frequência geral abaixo da mínima pesa mais que o número de disciplinas críticas
    expect(ordem(variante(breno, "B", { ...base, disciplinasVermelho: 5 }), variante(breno, "A", { ...base, frequenciaGeral: 70 }))).toEqual(["A", "B"]);
    // depois: mais disciplinas críticas, mais disciplinas no limite, menor média, menor frequência
    expect(ordem(variante(breno, "B", base), variante(breno, "A", { ...base, disciplinasVermelho: 2 }))).toEqual(["A", "B"]);
    expect(ordem(variante(breno, "B", base), variante(breno, "A", { ...base, disciplinasAmarelo: 1 }))).toEqual(["A", "B"]);
    expect(ordem(variante(breno, "B", base), variante(breno, "A", { ...base, mediaGeral: 4.9 }))).toEqual(["A", "B"]);
    expect(ordem(variante(breno, "B", base), variante(breno, "A", { ...base, frequenciaGeral: 85 }))).toEqual(["A", "B"]);
    // empate total: ordem alfabética; sem nenhuma nota: por último
    expect(ordem(variante(breno, "B", base), variante(breno, "A", base))).toEqual(["A", "B"]);
    expect(ordem(variante(ana, "Sem notas", { mediaGeral: null, frequenciaGeral: null }, null), ana, breno)).toEqual([breno.nome, ana.nome, "Sem notas"]);
  });

  it("calcula evolução e quem caiu", () => {
    expect(breno.resumo.mediaGeral).toBeCloseTo(3.9, 1);
    expect(caio.variacaoRecente).toBeCloseTo(-2.75);
    expect(t.cairam).toEqual([caio, breno]);
    expect(t.melhoraram).toEqual([]);
    const p3 = t.evolucao[2];
    expect(p3?.media).toBeCloseTo((2.95 + 9.25 + 5.25) / 3);
    expect(breno.evolucao[2]?.mediaTurma).toBeCloseTo(p3?.media ?? 0);
  });

  it("ordena as disciplinas pela dificuldade", () => {
    expect(t.disciplinas.map((d) => d.nome)).toEqual(["Matemática", "Língua Portuguesa"]); // empate em %: menor média da turma primeiro
    expect(t.disciplinas[0]?.celula.abaixoMedia).toBe(1);
    expect(breno.disciplinas[1]?.mediaTurma).toBeCloseTo((3.8 + 8.8333 + 7) / 3, 3);
  });
});

describe("textos do aluno", () => {
  it("abrem com a frase combinada", () => {
    const paragrafos = narrativaAluno(breno, t, P);
    expect(paragrafos).toHaveLength(4); // sem parágrafo de frequência: Breno não tem problema de faltas
    const [primeiro, evolucao, disciplinas, meta] = paragrafos;
    expect(primeiro).toMatch(/^Breno terminou o 3º bimestre com média geral 3,9 \(a mínima é 6,0\) e frequência de 90,0%\. Está abaixo da média da turma/);
    expect(evolucao).toBe("A média geral foi de 4,8 no 1º bimestre, 4,0 no 2º e 3,0 no 3º — caiu 1,0 ponto no último período.");
    expect(disciplinas).toBe("Está abaixo da média em 2 disciplinas: Matemática (3,8) e Língua Portuguesa (4,0).");
    expect(meta).toBe("Em Matemática e Língua Portuguesa, mesmo com 10 no 4º bimestre, vai depender da prova final.");
  });

  it("não cita a mínima para quem está bem", () => {
    expect(narrativaAluno(ana, t, P)[0]).toMatch(/^Ana terminou o 3º bimestre com média geral 9,0 e frequência de 100,0%\. Está acima/);
  });

  it("calcula faltas restantes", () => {
    // 80 aulas no ano ⇒ limite de 20 faltas; Breno tem 6 ⇒ restam 14 (não aparece)
    expect(narrativaAluno(breno, t, P).join(" ")).not.toContain("pode faltar no máximo");
    const turmaFaltosa = analisarTurma(
      { ...TURMA, alunos: [aluno("9", "Lara Faltosa")], registros: registros("9", { LP: [7, 7, 7], MAT: [7, 7, 7] }, 6) },
      PERIODOS,
      P,
    );
    const [lara] = turmaFaltosa.alunos;
    expect(narrativaAluno(lara!, turmaFaltosa, P).join(" ")).toContain(
      "Até o fim do ano, pode faltar no máximo 2 aulas em Língua Portuguesa e 2 aulas em Matemática.",
    );
  });

  it("aponta pontos fortes, de atenção e sugestões", () => {
    expect(pontosFortes(ana, t, P)).toEqual([
      "Língua Portuguesa: média 9,2, acima da turma (6,7).",
      "Matemática: média 8,8, acima da turma (6,5).",
      "Frequência de 100,0%: presença constante.",
    ]);
    expect(pontosFortes(breno, t, P)).toEqual(["Melhor resultado em Língua Portuguesa (média 4,0): um ponto de partida para as demais."]);
    expect(pontosAtencao(caio, t, P)).toEqual([
      "Língua Portuguesa: queda de 3,0 pontos no 3º bimestre (8,0 → 5,0).",
      "Matemática: queda de 2,3 pontos no 3º bimestre (7,8 → 5,5).",
    ]);
    expect(sugestoes(caio, t, P)[0]).toBe("Conversa individual para entender o que mudou no 3º bimestre: as notas caíram em 2 disciplinas.");
    expect(sugestoes(breno, t, P)).toContain("Preparar desde já para a prova final em Matemática e Língua Portuguesa.");
    expect(sugestoes(ana, t, P).at(-1)).toBe("Reconhecer o bom desempenho; Ana pode apoiar colegas em atividades de monitoria em Língua Portuguesa.");
  });

  it("mostra a meta quando ainda é possível", () => {
    const turmaMeta = analisarTurma(
      { ...TURMA, alunos: [aluno("8", "Iago Meta")], registros: registros("8", { LP: [5, 5, 5], MAT: [7, 7, 7] }) },
      PERIODOS,
      P,
    );
    const [iago] = turmaMeta.alunos;
    expect(narrativaAluno(iago!, turmaMeta, P).at(-1)).toBe(
      "Para alcançar a média mínima no ano, precisa de pelo menos 9,0 em Língua Portuguesa no 4º bimestre.",
    );
    expect(sugestoes(iago!, turmaMeta, P)).toContain("Combinar metas para o 4º bimestre: Língua Portuguesa ≥ 9,0.");
  });
});

describe("texto da turma", () => {
  it("resume grupos, disciplinas, frequência e variação", () => {
    const texto = narrativaTurma(t, P);
    expect(texto[0]).toBe(
      "1º Ano A tem 3 estudantes com matrícula ativa (1 estudante com outra situação, como transferência, fica fora desta análise).",
    );
    expect(texto[1]).toBe("Ao fim do 3º bimestre: 1 precisa de apoio, 1 está em atenção e 1 no caminho certo.");
    expect(texto[2]).toContain("A média passou de");
    expect(texto[3]).toBe("A disciplina com mais estudantes abaixo da média é Matemática (1 de 3).");
    expect(texto[4]).toBe("Nenhum estudante está com frequência geral abaixo da mínima ou perto dela.");
    expect(texto[5]).toBe("Do 2º para o 3º bimestre, 2 estudantes tiveram queda de 1,0 ponto ou mais na média geral e ninguém subiu o mesmo tanto.");
  });

  it("ordena o ranking do exemplo por grupo, sem perder ninguém", () => {
    const { dados } = gerarExemplo({ agora: new Date("2026-11-20T12:00:00Z") });
    for (const turma of dados.turmas) {
      const analise = analisarTurma(turma, dados.periodos, P);
      expect([...analise.ranking].sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"))).toEqual(analise.alunos);
      const pesos = analise.ranking.map((a) => (a.grupo ? GRUPOS.length - GRUPOS.indexOf(a.grupo) : 0));
      expect(pesos).toEqual([...pesos].sort((a, b) => b - a));
    }
  });

  it("aponta dificuldade coletiva no exemplo (Física do 2º B)", () => {
    const { dados } = gerarExemplo({ agora: new Date("2026-11-20T12:00:00Z") });
    const turma2B = dados.turmas.find((x) => x.codigo.endsWith("2B"));
    const analise = analisarTurma(turma2B!, dados.periodos, P);
    expect(analise.disciplinas[0]?.nome).toBe("Física");
    expect(analise.disciplinas[0]?.dificuldadeColetiva).toBe(true);
    expect(narrativaTurma(analise, P).join(" ")).toContain("vale olhar para a turma como um todo");
    // todo aluno ativo cai em exatamente um grupo (ou sem dados)
    const total = analise.grupos.apoio.length + analise.grupos.atencao.length + analise.grupos.caminho.length + analise.semDados.length;
    expect(total).toBe(analise.alunos.length);
  });
});

describe("textos com muitas disciplinas na mesma situação", () => {
  const disciplinas = ["A", "B", "C", "D"].map((c) => ({ codigo: c, nome: `Disc ${c}`, area: null, professor: null, cargaHorariaAnual: 80 }));
  const notas = { A: [5, 4.6, 4.2], B: [5, 4.6, 4.2], C: [5, 4.6, 4.2], D: [5, 4.6, 4.2] };
  // 8 faltas por período em 20 aulas: 24 faltas, acima do limite anual de 20 (25% de 80).
  const turma = analisarTurma({ ...TURMA, disciplinas, alunos: [aluno("9", "Rui Faltoso")], registros: registros("9", notas, 8) }, PERIODOS, P);
  const [rui] = turma.alunos;

  it("agrupa os pontos de atenção em vez de repetir disciplina por disciplina", () => {
    expect(pontosAtencao(rui!, turma, P)).toEqual([
      "Abaixo da média mínima (6,0) em 4 disciplinas: Disc A (4,6), Disc B (4,6), Disc C (4,6) e Disc D (4,6).",
      "Frequência geral de 60,0%, abaixo da mínima (75%).",
      "Limite de faltas do ano ultrapassado em 4 disciplinas (faltas de limite): Disc A (24 de 20), Disc B (24 de 20), Disc C (24 de 20) e Disc D (24 de 20).",
    ]);
  });

  it("não esconde disciplinas nas sugestões", () => {
    const dependem = sugestoes(rui!, turma, P).find((x) => x.startsWith("Preparar desde já"));
    expect(dependem).toBe("Preparar desde já para a prova final em Disc A, Disc B, Disc C e Disc D.");
  });

  it("descreve a queda constante mesmo sem salto no último período", () => {
    expect(narrativaAluno(rui!, turma, P)[1]).toBe("A média geral foi de 5,0 no 1º bimestre, 4,6 no 2º e 4,2 no 3º — vem caindo a cada período.");
  });

  it("escreve limites inteiros sem casa decimal e 'ninguém' quando ninguém mudou", () => {
    const texto = narrativaTurma(turma, P);
    expect(texto).toContain("1 estudante está com frequência geral abaixo de 75%.");
    expect(texto.at(-1)).toBe("Do 2º para o 3º bimestre, ninguém teve variação de 1,0 ponto ou mais na média geral.");
    // Grupos vazios não aparecem como "0 estão em atenção".
    expect(texto[1]).toBe("Ao fim do 3º bimestre: 1 precisa de apoio.");
  });
});

describe("motivo curto", () => {
  it("resume por que cada estudante está no grupo", () => {
    expect(motivoCurto(breno, P)).toBe("Abaixo da média em Matemática, Língua Portuguesa");
    expect(motivoCurto(caio, P)).toBe("Queda recente em Língua Portuguesa, Matemática");
    expect(motivoCurto(ana, P)).toBe("Média 9,0 · frequência 100,0%");
  });
});
