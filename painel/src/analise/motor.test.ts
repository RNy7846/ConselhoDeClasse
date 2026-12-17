// Porte de backend/tests/test_analytics.py: o motor em TS deve dar os mesmos resultados.
import { describe, expect, it } from "vitest";

import {
  PARAMETROS_PADRAO as P,
  ROTULO_QUADRANTE,
  cargaEstimada,
  celulaMapa,
  classificarQuadrante,
  criarParametros,
  descreverQueda,
  detectarQuedas,
  frequencia,
  lancamento,
  limiteFaltas,
  media,
  notaEfetiva,
  percentualFaltas,
  piorSemaforo,
  resumirAluno,
  resumirDisciplina,
  simular,
  type Quadrante,
  type ResumoDisciplina,
} from "./motor";

const lc = (periodo: number, nota: number | null, faltas = 0, aulas: number | null = 20) =>
  lancamento(periodo, { nota, faltas, aulasDadas: aulas });

describe("básicos", () => {
  it("frequência sem aulas não divide por zero", () => {
    expect(frequencia(3, 0)).toBeNull();
    expect(frequencia(0, null)).toBeNull();
    expect(percentualFaltas(2, 0)).toBeNull();
    expect(frequencia(10, 40)).toBe(75);
    expect(frequencia(50, 40)).toBe(0);
    expect(frequencia(-1, 40)).toBe(100);
  });

  it("nota nula não é zero", () => {
    expect(media([null, null])).toBeNull();
    expect(media([8, null, 6])).toBe(7);
    expect(notaEfetiva(null, null)).toBeNull();
    expect(notaEfetiva(4, null)).toBe(4);
    expect(notaEfetiva(4, 6.5)).toBe(6.5);
    expect(notaEfetiva(7, 5)).toBe(7);
    expect(notaEfetiva(null, 6)).toBe(6);
  });

  it("limite anual de faltas", () => {
    expect(limiteFaltas(80, 75)).toBe(20);
    expect(limiteFaltas(160, 75)).toBe(40);
    expect(limiteFaltas(81, 75)).toBe(20);
    expect(limiteFaltas(0, 75)).toBeNull();
    expect(limiteFaltas(null, 75)).toBeNull();
    const lancs = [
      lancamento(1, { nota: 7, aulasDadas: 18, aulasPrevistas: 20 }),
      lancamento(2, { nota: 7, aulasDadas: 19, aulasPrevistas: 20 }),
    ];
    expect(cargaEstimada(lancs, null, 4)).toBe(80);
    expect(cargaEstimada(lancs, 160, 4)).toBe(160);
    expect(cargaEstimada([lancamento(1, { nota: 7 })], null, 4)).toBeNull();
  });

  it("parâmetros inválidos", () => {
    expect(() => criarParametros({ frequenciaMinima: 85, frequenciaAlerta: 80 })).toThrow();
    expect(() => criarParametros({ pesoMediaAnual: 1 })).toThrow();
    expect(() => criarParametros({ numeroPeriodos: 0 })).toThrow();
    expect(() => criarParametros({ mediaMinima: 11 })).toThrow();
    expect(criarParametros({ mediaMinima: 5 }).mediaMinima).toBe(5);
  });
});

describe("semáforo", () => {
  it("média exatamente na mínima não é vermelho", () => {
    // 6,1 + 5,8 + 6,1 em ponto flutuante dá 5,999999999999999
    const r = resumirDisciplina([lc(1, 6.1), lc(2, 5.8), lc(3, 6.1)], P);
    expect(r.media).toBeCloseTo(6);
    expect(r.semaforo).toBe("amarelo");
    expect(r.motivos[0]).toContain("no limite");
  });

  it("faixas de média", () => {
    expect(resumirDisciplina([lc(1, 5.99)], P).semaforo).toBe("vermelho");
    expect(resumirDisciplina([lc(1, 6.49)], P).semaforo).toBe("amarelo");
    expect(resumirDisciplina([lc(1, 6.5)], P).semaforo).toBe("verde");
  });

  it("frequência exatamente 75% e 80%", () => {
    const exata75 = resumirDisciplina([lc(1, 8, 10, 40)], P);
    expect(exata75.frequencia).toBe(75);
    expect(exata75.semaforo).toBe("amarelo");
    expect(resumirDisciplina([lc(1, 8, 8, 40)], P).semaforo).toBe("verde");
    const abaixo = resumirDisciplina([lc(1, 8, 11, 40)], P);
    expect(abaixo.semaforo).toBe("vermelho");
    expect(abaixo.motivos[0]).toContain("Frequência 72,5%");
  });

  it("faltas restantes no limite exato", () => {
    const noLimite = resumirDisciplina([lc(1, 8, 10, 20), lc(2, 8, 10, 60)], P, 80);
    expect(noLimite.limiteFaltas).toBe(20);
    expect(noLimite.faltasRestantes).toBe(0);
    expect(noLimite.frequencia).toBe(75);
    expect(noLimite.semaforo).toBe("amarelo");

    const passou = resumirDisciplina([lc(1, 8, 10, 20), lc(2, 8, 11, 60)], P, 80);
    expect(passou.faltasRestantes).toBe(-1);
    expect(passou.semaforo).toBe("vermelho");
    expect(passou.motivos.some((m) => m.includes("reprovação por falta"))).toBe(true);
  });

  it("faltas projetadas no ritmo atual", () => {
    const r = resumirDisciplina([lc(1, 7, 2, 20)], P, 80);
    expect(r.faltasRestantes).toBe(18);
    expect(r.faltasProjetadas).toBe(8);
    const semLimite = resumirDisciplina([lc(1, 7, 2, 20)], P, 80, { considerarLimiteAnual: false });
    expect(semLimite.limiteFaltas).toBeNull();
    expect(semLimite.faltasRestantes).toBeNull();
  });

  it("sem dados e aulas zeradas", () => {
    const vazio = resumirDisciplina([lc(1, null, 0, 0)], P);
    expect(vazio.semaforo).toBe("sem_dados");
    expect(vazio.media).toBeNull();
    expect(vazio.frequencia).toBeNull();
    expect(resumirDisciplina([lc(1, 9, 0, null)], P).semaforo).toBe("verde");
    expect(resumirDisciplina([], P).semaforo).toBe("sem_dados");
  });

  it("resumo do aluno", () => {
    const aluno = resumirAluno(
      {
        Matemática: resumirDisciplina([lc(1, 4)], P),
        História: resumirDisciplina([lc(1, 6.2)], P),
        Inglês: resumirDisciplina([lc(1, 9)], P),
        Artes: resumirDisciplina([lc(1, null, 0, 0)], P),
      },
      P,
    );
    expect(aluno.semaforo).toBe("vermelho");
    expect(aluno.mediaGeral).toBeCloseTo((4 + 6.2 + 9) / 3);
    expect(aluno.disciplinasVermelho).toBe(1);
    expect(aluno.disciplinasAmarelo).toBe(1);
    expect(aluno.disciplinasAbaixoMedia).toBe(1);
    expect(aluno.motivos[0]?.startsWith("Matemática:")).toBe(true);
    expect(piorSemaforo([])).toBe("sem_dados");
  });

  it("frequência geral ponderada pelas aulas", () => {
    const aluno = resumirAluno(
      { A: resumirDisciplina([lc(1, 8, 0, 10)], P), B: resumirDisciplina([lc(1, 8, 30, 90)], P) },
      P,
    );
    expect(aluno.frequenciaGeral).toBeCloseTo(70);
    expect(aluno.semaforo).toBe("vermelho");
    expect(aluno.disciplinasRiscoFalta).toBe(1);
    expect(aluno.quadrante).toBe("atencao_frequencia");
  });

  it("aceita resumos prontos", () => {
    const r: ResumoDisciplina = {
      media: null,
      notasLancadas: 0,
      faltas: 0,
      aulasDadas: 0,
      frequencia: null,
      limiteFaltas: null,
      faltasRestantes: null,
      faltasProjetadas: null,
      semaforo: "sem_dados",
      motivos: [],
    };
    expect(resumirAluno({ X: r }, P).semaforo).toBe("sem_dados");
  });
});

describe("quadrantes", () => {
  const casos: [number | null, number | null, Quadrante | null][] = [
    [6.0, 80.0, "bom_desempenho"], // limites exatos contam como "ok"
    [5.9, 95.0, "dificuldade_aprendizagem"],
    [4.0, 60.0, "risco_infrequencia"],
    [8.0, 79.9, "atencao_frequencia"],
    [null, 90.0, null],
    [7.0, null, null],
  ];
  it.each(casos)("média %s, frequência %s → %s", (m, f, esperado) => {
    expect(classificarQuadrante(m, f, P)).toBe(esperado);
    if (esperado) expect(ROTULO_QUADRANTE[esperado]).toBeTruthy();
  });
});

describe("quedas", () => {
  it("queda de exatamente dois pontos dispara alerta", () => {
    const alertas = detectarQuedas([lc(1, 8), lc(2, 7), lc(3, 5.5)], P);
    expect(alertas).toHaveLength(1);
    const [a] = alertas;
    expect(a).toMatchObject({ tipo: "nota", periodo: 3, referencia: 7.5, variacao: -2 });
    expect(descreverQueda(a!)).toContain("Queda de 2,0 pontos no 3º período");
  });

  it("queda menor que o limiar e primeiro período não alertam", () => {
    expect(detectarQuedas([lc(1, 8), lc(2, 6.1)], P)).toEqual([]);
    expect(detectarQuedas([lc(1, 0)], P)).toEqual([]);
  });

  it("ignora notas nulas e usa a nota sem recuperação", () => {
    const alertas = detectarQuedas([lc(1, 8), lc(2, null), lancamento(3, { nota: 5, recuperacao: 9, aulasDadas: 20 })], P);
    expect(alertas.map((a) => [a.tipo, a.periodo, a.atual])).toEqual([["nota", 3, 5]]);
  });

  it("salto de faltas", () => {
    const alertas = detectarQuedas([lc(1, 7, 1, 20), lc(2, 7, 1, 20), lc(3, 7, 4, 20), lc(4, 7, 9, 0)], P);
    expect(alertas.map((a) => [a.tipo, a.periodo])).toEqual([["faltas", 3]]);
    expect(alertas[0]?.variacao).toBeCloseTo(15);
    expect(descreverQueda(alertas[0]!)).toContain("p.p.");
  });
});

describe("mapa de calor", () => {
  it("célula", () => {
    const c = celulaMapa([5, 6, 8, null], [90, null, 70, 80], P);
    expect(c.alunosAvaliados).toBe(3);
    expect(c.abaixoMedia).toBe(1);
    expect(c.percentualAbaixo).toBeCloseTo(100 / 3);
    expect(c.media).toBeCloseTo(19 / 3);
    expect(c.frequenciaMedia).toBe(80);
    const vazia = celulaMapa([null], [null], P);
    expect(vazia.media).toBeNull();
    expect(vazia.percentualAbaixo).toBeNull();
    expect(vazia.alunosAvaliados).toBe(0);
  });
});

describe("simulador", () => {
  it("nota necessária nos períodos restantes", () => {
    const s = simular([lc(1, 5), lc(2, 5)], P);
    expect(s.situacao).toBe("possivel");
    expect(s.periodosRestantes).toEqual([3, 4]);
    expect(s.notaNecessariaRestantes).toBe(7);
    expect(s.mediaProjetada).toBe(5);
    expect(s.notaNecessariaFinal).toBe(5); // (5 − 0,6×5) ÷ 0,4
    expect(s.mensagem).toContain("7,0");
  });

  it("arredonda para cima", () => {
    expect(simular([lc(1, 5.5), lc(2, 5.6)], P).notaNecessariaRestantes).toBe(6.5); // 6,45 → 6,5
  });

  it("aprovado antecipadamente e no limite", () => {
    expect(simular([lc(1, 9), lc(2, 9), lc(3, 9)], P).situacao).toBe("aprovado");
    const fechado = simular([1, 2, 3, 4].map((p) => lc(p, 6)), P);
    expect(fechado.situacao).toBe("aprovado");
    expect(fechado.mediaProjetada).toBe(6);
  });

  it("depende da final", () => {
    const s = simular([lc(1, 4), lc(2, 4), lc(3, 4)], P);
    expect(s.situacao).toBe("depende_da_final");
    expect(s.notaNecessariaRestantes).toBeNull();
    expect(s.notaNecessariaFinal).toBe(4.3); // média máx. 5,5 → (5 − 3,3) ÷ 0,4 = 4,25 → 4,3
    const fechado = simular([1, 2, 3, 4].map((p) => lc(p, 5)), P);
    expect(fechado.situacao).toBe("depende_da_final");
    expect(fechado.notaNecessariaFinal).toBe(5);
  });

  it("reprovado", () => {
    expect(simular([1, 2, 3, 4].map((p) => lc(p, 0)), P).situacao).toBe("reprovado");
    const exigente = criarParametros({ pesoMediaAnual: 0.8 });
    expect(simular([lc(1, 0), lc(2, 0), lc(3, 0)], exigente).situacao).toBe("reprovado");
  });

  it("usa recuperação e trata nota nula como restante", () => {
    const s = simular([lancamento(1, { nota: 4, recuperacao: 6 }), lc(2, null), lc(3, 6)], P);
    expect(s.notasConsideradas).toEqual({ 1: 6, 3: 6 });
    expect(s.periodosRestantes).toEqual([2, 4]);
    expect(s.mediaAtual).toBe(6);
    expect(s.notaNecessariaRestantes).toBe(6);
  });

  it("com hipóteses", () => {
    const s = simular([lc(1, 5), lc(2, 5)], P, { 3: 8, 1: 10, 9: 10 });
    expect(s.periodosHipoteticos).toEqual([3]); // período 1 já tem nota; 9 não existe
    expect(s.notasConsideradas).toEqual({ 1: 5, 2: 5, 3: 8 });
    expect(s.notaNecessariaRestantes).toBe(6);
    expect(simular([lc(1, 5), lc(2, 5)], P, { 3: 7, 4: 7 }).situacao).toBe("aprovado");
    expect(() => simular([], P, { 1: 11 })).toThrow();
  });

  it("sem notas lançadas", () => {
    const s = simular([], P);
    expect(s.mediaAtual).toBeNull();
    expect(s.notaNecessariaRestantes).toBe(6);
    expect(s.situacao).toBe("possivel");
  });
});
