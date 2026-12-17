import { describe, expect, it } from "vitest";

import { detectarQuedas, lancamento, PARAMETROS_PADRAO as P, resumirAluno, resumirDisciplina } from "../analise/motor";
import { Aleatorio } from "./aleatorio";
import { gerarExemplo, type PerfilExemplo } from "./exemplo";
import { nomeExibido, primeiroNome, type DadosSige, type Turma } from "./modelo";
import { ErroDados, lerDados } from "./validar";

const AGORA = new Date("2026-11-20T12:00:00Z");
const { dados, perfis } = gerarExemplo({ agora: AGORA });

function turma(sufixo: string): Turma {
  const t = dados.turmas.find((x) => x.codigo.endsWith(`-${sufixo}`));
  if (!t) throw new Error(sufixo);
  return t;
}

function resumoDoAluno(t: Turma, matricula: string) {
  const porDisc = Object.fromEntries(
    t.disciplinas.map((d) => {
      const lancs = t.registros
        .filter((r) => r.matricula === matricula && r.disciplina === d.codigo)
        .map((r) => lancamento(r.periodo, r));
      return [d.nome, resumirDisciplina(lancs, P, d.cargaHorariaAnual)];
    }),
  );
  return resumirAluno(porDisc, P);
}

describe("gerador pseudoaleatório", () => {
  it("é determinístico por semente", () => {
    const a = new Aleatorio("x");
    const b = new Aleatorio("x");
    const c = new Aleatorio("y");
    const sa = Array.from({ length: 5 }, () => a.proximo());
    expect(Array.from({ length: 5 }, () => b.proximo())).toEqual(sa);
    expect(Array.from({ length: 5 }, () => c.proximo())).not.toEqual(sa);
    for (let i = 0; i < 200; i++) {
      const v = a.inteiro(3, 5);
      expect(v).toBeGreaterThanOrEqual(3);
      expect(v).toBeLessThanOrEqual(5);
    }
  });
});

describe("dados de exemplo", () => {
  it("são sempre os mesmos para a mesma semente", () => {
    expect(gerarExemplo({ agora: AGORA }).dados).toEqual(dados);
    expect(gerarExemplo({ agora: AGORA, semente: "outra" }).dados).not.toEqual(dados);
  });

  it("montam o cenário combinado", () => {
    expect(dados.origem).toBe("exemplo");
    expect(dados.periodos.map((p) => [p.nome, p.encerrado])).toEqual([
      ["1º Bimestre", true],
      ["2º Bimestre", true],
      ["3º Bimestre", true],
      ["4º Bimestre", false],
    ]);
    expect(dados.turmas).toHaveLength(6);
    const nomes = new Set<string>();
    for (const t of dados.turmas) {
      expect(t.alunos.length).toBeGreaterThanOrEqual(25);
      expect(t.alunos.length).toBeLessThanOrEqual(31);
      expect(t.disciplinas).toHaveLength(8);
      for (const a of t.alunos) nomes.add(a.nome);
      // número de chamada em ordem alfabética
      const ordenados = [...t.alunos].sort((x, y) => (x.numeroChamada ?? 0) - (y.numeroChamada ?? 0)).map((a) => a.nome);
      expect(ordenados).toEqual([...ordenados].sort((x, y) => x.localeCompare(y, "pt-BR")));
    }
    expect(nomes.size).toBe(dados.turmas.reduce((s, t) => s + t.alunos.length, 0)); // nomes únicos
  });

  it("tem transferidos só em 1B e 3B, com lançamentos apenas do 1º período", () => {
    for (const t of dados.turmas) {
      const inativos = t.alunos.filter((a) => !a.ativo);
      expect(inativos).toHaveLength(["1B", "3B"].some((s) => t.codigo.endsWith(s)) ? 1 : 0);
      for (const a of inativos) {
        expect(a.situacao).toBe("Transferida");
        expect(new Set(t.registros.filter((r) => r.matricula === a.matricula).map((r) => r.periodo))).toEqual(new Set([1]));
      }
    }
  });

  it("deixa Química do 3º A sem notas no 3º bimestre e avisa", () => {
    const t = turma("3A");
    const qui = t.registros.filter((r) => r.disciplina === "QUI" && r.periodo === 3);
    expect(qui.length).toBeGreaterThan(0);
    expect(qui.every((r) => r.nota === null && r.recuperacao === null)).toBe(true);
    expect(t.avisos[0]).toContain("Química");
  });

  it("os perfis plantados aparecem no motor", () => {
    const porPerfil = new Map<PerfilExemplo, string[]>();
    for (const t of dados.turmas) {
      for (const a of t.alunos) {
        const perfil = perfis.get(a.matricula);
        if (!perfil) throw new Error("sem perfil");
        const lista = porPerfil.get(perfil) ?? [];
        lista.push(resumoDoAluno(t, a.matricula).semaforo);
        porPerfil.set(perfil, lista);
      }
    }
    expect(porPerfil.get("infrequente")?.every((s) => s === "vermelho")).toBe(true);
    const exemplares = porPerfil.get("exemplar") ?? [];
    expect(exemplares.filter((s) => s === "verde").length / exemplares.length).toBeGreaterThan(0.8);
  });

  it("quem tem queda brusca mostra a queda no 3º bimestre", () => {
    let comAlerta = 0;
    let total = 0;
    for (const t of dados.turmas) {
      for (const a of t.alunos.filter((x) => perfis.get(x.matricula) === "queda_brusca")) {
        total++;
        const alertas = t.disciplinas.flatMap((d) =>
          detectarQuedas(
            t.registros.filter((r) => r.matricula === a.matricula && r.disciplina === d.codigo).map((r) => lancamento(r.periodo, r)),
            P,
          ),
        );
        if (alertas.some((x) => x.tipo === "nota" && x.periodo === 3)) comAlerta++;
      }
    }
    expect(total).toBeGreaterThan(6);
    expect(comAlerta).toBe(total);
  });

  it("Física do 2º B é um gargalo coletivo", () => {
    const mediaFis = (t: Turma) => {
      const notas = t.registros.filter((r) => r.disciplina === "FIS" && r.nota !== null).map((r) => r.nota as number);
      return notas.reduce((s, v) => s + v, 0) / notas.length;
    };
    expect(mediaFis(turma("2B"))).toBeLessThan(mediaFis(turma("2A")) - 1.5);
  });

  it("um aluno do 2º A tem nome social", () => {
    const comNomeSocial = turma("2A").alunos.filter((a) => a.nomeSocial);
    expect(comNomeSocial).toHaveLength(1);
    expect(nomeExibido(comNomeSocial[0]!)).toBe(comNomeSocial[0]!.nomeSocial);
  });
});

describe("primeiro nome", () => {
  it.each([
    ["Breno Silva Costa", "Breno"],
    ["Maria Eduarda Lima Rocha", "Maria Eduarda"],
    ["João Pedro Santos", "João Pedro"],
    ["Ana Silva Costa", "Ana"],
    ["Ana Clara Souza", "Ana Clara"],
  ])("%s → %s", (nome, esperado) => {
    expect(primeiroNome({ nome, nomeSocial: null })).toBe(esperado);
  });
  it("usa o nome social", () => {
    expect(primeiroNome({ nome: "Fulano Tal", nomeSocial: "Alice Tal" })).toBe("Alice");
  });
});

describe("leitura de arquivo", () => {
  it("lê de volta o que foi baixado", () => {
    expect(lerDados(JSON.stringify(dados))).toEqual(dados);
  });

  const alterar = (mudar: (d: DadosSige) => void) => {
    const copia = structuredClone(dados);
    mudar(copia);
    return JSON.stringify(copia);
  };

  it.each([
    ["JSON quebrado", "{", "não é um JSON válido"],
    ["outro formato", JSON.stringify({ formato: "x" }), "não foi gerado pelo Painel"],
    ["versão nova", alterar((d) => Object.assign(d, { versao: 2 })), "versão mais nova"],
    ["nota fora da escala", alterar((d) => Object.assign(d.turmas[0]!.registros[0]!, { nota: 11 })), "entre 0 e 10"],
    ["aluno desconhecido", alterar((d) => Object.assign(d.turmas[0]!.registros[0]!, { matricula: "x" })), "não está na turma"],
    ["lançamento repetido", alterar((d) => d.turmas[0]!.registros.push({ ...d.turmas[0]!.registros[0]! })), "repetido"],
    ["faltas negativas", alterar((d) => Object.assign(d.turmas[0]!.registros[0]!, { faltas: -1 })), "faltas"],
  ])("recusa: %s", (_nome, conteudo, trecho) => {
    expect(() => lerDados(conteudo)).toThrow(ErroDados);
    expect(() => lerDados(conteudo)).toThrow(trecho);
  });

  it("ignora campos desconhecidos (não carrega nada além do formato)", () => {
    const lido = lerDados(alterar((d) => Object.assign(d.turmas[0]!.alunos[0]!, { cpf: "000", responsavel: "Fulana" })));
    expect(Object.keys(lido.turmas[0]!.alunos[0]!).sort()).toEqual(
      ["ativo", "matricula", "nome", "nomeSocial", "numeroChamada", "situacao"].sort(),
    );
  });
});
