// Dados FICTÍCIOS para o modo exemplo: porte do MockSigeCollector (backend/scraper/mock.py).
// Mesma semente ⇒ mesmos dados. Cada valor deriva de uma semente própria
// (aluno × disciplina × período), então a geração não depende da ordem.
//
// Cenário: 6 turmas, 25–30 alunos cada, 8 disciplinas, 4 bimestres com 3 já lançados.
// Perfis plantados: exemplar, regular, dificuldade de aprendizagem, infrequente, queda brusca
// no período mais recente (com salto de faltas), limítrofe e atenção à frequência; 1B e 3B
// têm um aluno transferido. Gargalos: Física no 2º B e Matemática no 1º A. Química do 3º A
// sem notas no período mais recente (professor não lançou).

import { Aleatorio } from "./aleatorio";
import { FORMATO, VERSAO, type Aluno, type DadosSige, type Disciplina, type Periodo, type Registro, type Turma } from "./modelo";

export type PerfilExemplo =
  | "exemplar"
  | "regular"
  | "dificuldade_aprendizagem"
  | "infrequente"
  | "queda_brusca"
  | "limitrofe"
  | "atencao_frequencia"
  | "transferido";

// (código, nome, área, carga horária anual em aulas)
const DISCIPLINAS: readonly (readonly [string, string, string, number])[] = [
  ["LP", "Língua Portuguesa", "Linguagens", 160],
  ["MAT", "Matemática", "Matemática", 160],
  ["FIS", "Física", "Ciências da Natureza", 80],
  ["QUI", "Química", "Ciências da Natureza", 80],
  ["BIO", "Biologia", "Ciências da Natureza", 80],
  ["HIS", "História", "Ciências Humanas", 80],
  ["GEO", "Geografia", "Ciências Humanas", 80],
  ["ING", "Língua Inglesa", "Linguagens", 80],
];

const CURSOS = { EM: "Ensino Médio Regular", INF: "Técnico em Informática Integrado ao Ensino Médio" } as const;

// (sufixo, nome, série, turno, curso)
const TURMAS: readonly (readonly [string, string, string, string, keyof typeof CURSOS])[] = [
  ["1A", "1º Ano A", "1ª série", "Manhã", "EM"],
  ["1B", "1º Ano B", "1ª série", "Tarde", "EM"],
  ["2A", "2º Ano A", "2ª série", "Integral", "INF"],
  ["2B", "2º Ano B", "2ª série", "Tarde", "EM"],
  ["3A", "3º Ano A", "3ª série", "Integral", "INF"],
  ["3B", "3º Ano B", "3ª série", "Tarde", "EM"],
];

const GARGALOS: Readonly<Record<string, number>> = { "2B|FIS": -2.3, "1A|MAT": -1.4 };
const TURMAS_COM_TRANSFERIDO = new Set(["1B", "3B"]);
const NOTAS_PENDENTES = new Set(["3A|QUI"]);

const PROPORCOES: readonly (readonly [PerfilExemplo, number])[] = [
  ["exemplar", 0.18],
  ["dificuldade_aprendizagem", 0.12],
  ["infrequente", 0.08],
  ["queda_brusca", 0.08],
  ["limitrofe", 0.1],
  ["atencao_frequencia", 0.06],
];

const PRIMEIROS_NOMES = [
  "Ana", "Beatriz", "Camila", "Daniela", "Eduarda", "Fernanda", "Gabriela", "Heloísa",
  "Isabela", "Júlia", "Larissa", "Letícia", "Manuela", "Mariana", "Natália", "Rafaela",
  "Sofia", "Valentina", "Yasmin", "Lívia", "Alice", "Clara", "Lara", "Bianca", "Vitória",
  "Arthur", "Bernardo", "Caio", "Davi", "Enzo", "Felipe", "Gabriel", "Gustavo", "Heitor",
  "Igor", "João Pedro", "Kauã", "Lucas", "Matheus", "Miguel", "Nicolas", "Otávio", "Pedro",
  "Rafael", "Samuel", "Thiago", "Vinícius", "Wesley", "Yuri", "Luan", "Breno", "Cauã",
  "Diego", "Emanuel", "Francisco", "Antônio", "Iago", "Ítalo", "Levi", "Maria Eduarda",
];
const SOBRENOMES = [
  "Silva", "Santos", "Oliveira", "Souza", "Lima", "Pereira", "Ferreira", "Costa",
  "Rodrigues", "Almeida", "Nascimento", "Carvalho", "Araújo", "Ribeiro", "Gomes", "Martins",
  "Barbosa", "Rocha", "Moreira", "Cavalcante", "Freitas", "Monteiro", "Teixeira", "Mendes",
  "Batista", "Holanda", "Bezerra", "Sampaio", "Pinheiro", "Queiroz", "Macedo", "Farias",
  "Castro", "Brito",
];
const PROFESSORES = [
  "Helena Duarte", "Marcos Vieira", "Patrícia Leal", "Roberto Antunes", "Sandra Coelho",
  "Tiago Moura", "Cláudia Rangel", "Eduardo Paiva", "Fátima Sales", "Jorge Tavares",
  "Lúcia Prado", "Renato Fontes",
];

export const SEMENTE_EXEMPLO = "sige-painel-exemplo";

export interface OpcoesExemplo {
  semente?: string;
  anoLetivo?: number;
  numeroPeriodos?: number;
  agora?: Date;
}

interface AlunoPlanejado {
  aluno: Aluno;
  perfil: PerfilExemplo;
}

const limitar = (v: number, min = 0, max = 10) => Math.max(min, Math.min(max, v));
const umaCasa = (v: number) => Math.round(v * 10) / 10;

/** Gera o conjunto de dados fictícios. `perfis` (matrícula → perfil) serve de gabarito nos testes. */
export function gerarExemplo(opcoes: OpcoesExemplo = {}): { dados: DadosSige; perfis: Map<string, PerfilExemplo> } {
  const semente = opcoes.semente ?? SEMENTE_EXEMPLO;
  const ano = opcoes.anoLetivo ?? 2026;
  const n = Math.max(1, opcoes.numeroPeriodos ?? 4);
  const lancados = Math.max(1, n - 1);
  const periodoQueda = lancados >= 2 ? lancados : null;
  const perfis = new Map<string, PerfilExemplo>();

  const nomePeriodo = n === 4 ? "Bimestre" : n === 3 ? "Trimestre" : n === 2 ? "Semestre" : "Período";
  const periodos: Periodo[] = Array.from({ length: n }, (_, i) => ({
    ordem: i + 1,
    nome: `${i + 1}º ${nomePeriodo}`,
    encerrado: i + 1 <= lancados,
  }));

  const usados = new Set<string>();
  const turmas: Turma[] = TURMAS.map(([sufixo, nome, serie, turno, curso], tIdx) => {
    const roster = gerarRoster(semente, ano, sufixo, tIdx, usados);
    for (const a of roster) perfis.set(a.aluno.matricula, a.perfil);

    const disciplinas: Disciplina[] = DISCIPLINAS.map(([codigo, nomeDisc, area, carga], dIdx) => ({
      codigo,
      nome: nomeDisc,
      area,
      professor: `Prof. ${PROFESSORES[(dIdx * 3 + tIdx) % PROFESSORES.length]}`,
      cargaHorariaAnual: carga,
    }));

    const registros: Registro[] = [];
    for (const [codigo, , , carga] of DISCIPLINAS) {
      for (const planejado of roster) {
        for (let ordem = 1; ordem <= lancados; ordem++) {
          if (planejado.perfil === "transferido" && ordem > 1) continue;
          registros.push(gerarRegistro(semente, planejado, sufixo, codigo, carga, ordem, { n, lancados, periodoQueda }));
        }
      }
    }

    const avisos = [...NOTAS_PENDENTES]
      .filter((chave) => chave.startsWith(`${sufixo}|`))
      .map((chave) => {
        const cod = chave.split("|")[1];
        const disc = DISCIPLINAS.find((d) => d[0] === cod);
        return `${disc?.[1] ?? cod}: notas do ${lancados}º período ainda não lançadas no SIGE.`;
      });
    if (lancados < n) avisos.push(`${lancados + 1}º período e seguintes ainda sem lançamentos.`);

    return {
      codigo: `${ano}-${sufixo}`,
      nome,
      serie,
      turno,
      curso: CURSOS[curso],
      disciplinas,
      alunos: roster.map((a) => a.aluno),
      registros,
      avisos,
    };
  });

  return {
    dados: {
      formato: FORMATO,
      versao: VERSAO,
      origem: "exemplo",
      geradoEm: (opcoes.agora ?? new Date()).toISOString(),
      escola: "Escola Exemplo (dados fictícios)",
      anoLetivo: ano,
      periodos,
      turmas,
    },
    perfis,
  };
}

function distribuirPerfis(n: number, rng: Aleatorio): PerfilExemplo[] {
  const lista: PerfilExemplo[] = [];
  for (const [perfil, proporcao] of PROPORCOES) {
    for (let i = 0; i < Math.max(1, Math.round(n * proporcao)); i++) lista.push(perfil);
  }
  while (lista.length < n) lista.push("regular");
  return rng.embaralhar(lista);
}

function gerarRoster(semente: string, ano: number, sufixo: string, tIdx: number, usados: Set<string>): AlunoPlanejado[] {
  const rng = new Aleatorio(`${semente}|${ano}-${sufixo}|roster`);
  const perfis = distribuirPerfis(rng.inteiro(25, 30), rng);
  if (TURMAS_COM_TRANSFERIDO.has(sufixo)) perfis.push("transferido");

  const gerados = perfis.map((perfil, i) => {
    let nome = "";
    let sobrenomes = "";
    do {
      sobrenomes = rng.amostra(SOBRENOMES, 2).join(" ");
      nome = `${rng.escolher(PRIMEIROS_NOMES)} ${sobrenomes}`;
    } while (usados.has(nome));
    usados.add(nome);
    const nomeSocial = sufixo === "2A" && i === 5 ? `${rng.escolher(PRIMEIROS_NOMES)} ${sobrenomes}` : null;
    return { nome, nomeSocial, perfil, matricula: `${ano}${String(tIdx + 1).padStart(2, "0")}${String(i + 1).padStart(3, "0")}` };
  });

  // Matrícula na ordem de geração; número de chamada em ordem alfabética.
  return [...gerados]
    .sort((x, y) => x.nome.localeCompare(y.nome, "pt-BR"))
    .map((g, i) => ({
      perfil: g.perfil,
      aluno: {
        matricula: g.matricula,
        nome: g.nome,
        nomeSocial: g.nomeSocial,
        numeroChamada: i + 1,
        ativo: g.perfil !== "transferido",
        situacao: g.perfil === "transferido" ? "Transferida" : "Ativa",
      },
    }));
}

const parametrosCache = new Map<string, { params: Map<string, [number, number]>; queda: Set<string> }>();

function parametrosAluno(semente: string, planejado: AlunoPlanejado) {
  const chave = `${semente}|${planejado.aluno.matricula}`;
  const salvo = parametrosCache.get(chave);
  if (salvo) return salvo;
  const rng = new Aleatorio(`${chave}|parametros`);
  const codigos = DISCIPLINAS.map((d) => d[0]);
  const dificeis = new Set(rng.amostra(["MAT", "FIS", "QUI", "LP", "BIO"], rng.inteiro(3, 4)));
  const faltosas = new Set(rng.amostra(codigos, rng.inteiro(1, 2)));
  const queda = new Set(rng.amostra(codigos, rng.inteiro(3, 5)));
  const params = new Map<string, [number, number]>();
  for (const cod of codigos) {
    let hab: number;
    let falta: number;
    switch (planejado.perfil) {
      case "exemplar":
        [hab, falta] = [rng.uniforme(8.3, 9.6), rng.uniforme(0, 0.04)];
        break;
      case "dificuldade_aprendizagem":
        hab = dificeis.has(cod) ? rng.uniforme(3.0, 5.2) : rng.uniforme(5.8, 7.0);
        falta = rng.uniforme(0, 0.06);
        break;
      case "infrequente":
        [hab, falta] = [rng.uniforme(2.8, 5.0), rng.uniforme(0.3, 0.45)];
        break;
      case "queda_brusca":
        [hab, falta] = [rng.uniforme(7.2, 8.8), rng.uniforme(0.02, 0.06)];
        break;
      case "limitrofe":
        hab = rng.uniforme(5.4, 6.4);
        falta = faltosas.has(cod) ? rng.uniforme(0.22, 0.27) : rng.uniforme(0.05, 0.12);
        break;
      case "atencao_frequencia":
        [hab, falta] = [rng.uniforme(7.0, 8.8), rng.uniforme(0.21, 0.32)];
        break;
      default:
        [hab, falta] = [rng.uniforme(6.3, 8.2), rng.uniforme(0.02, 0.1)];
    }
    params.set(cod, [hab, falta]);
  }
  const resultado = { params, queda: planejado.perfil === "queda_brusca" ? queda : new Set<string>() };
  parametrosCache.set(chave, resultado);
  return resultado;
}

function gerarRegistro(
  semente: string,
  planejado: AlunoPlanejado,
  sufixo: string,
  codigo: string,
  carga: number,
  ordem: number,
  cenario: { n: number; lancados: number; periodoQueda: number | null },
): Registro {
  const { params, queda } = parametrosAluno(semente, planejado);
  let [hab, falta] = params.get(codigo) ?? [6, 0.05];
  const matricula = planejado.aluno.matricula;
  const rng = new Aleatorio(`${semente}|${matricula}|${codigo}|${ordem}`);
  hab += GARGALOS[`${sufixo}|${codigo}`] ?? 0;

  if (planejado.perfil === "queda_brusca" && cenario.periodoQueda) {
    if (ordem === cenario.periodoQueda) {
      falta = Math.max(falta, rng.uniforme(0.18, 0.3)); // salto de faltas: alerta de evasão
      if (queda.has(codigo)) hab -= rng.uniforme(2.6, 4.0);
    } else if (ordem > cenario.periodoQueda) {
      falta = 0.15;
      if (queda.has(codigo)) hab -= 1.5;
    }
  }

  let nota: number | null = umaCasa(limitar(hab + rng.gauss(0, 0.45)));
  const previstas = Math.max(1, Math.round(carga / cenario.n));
  const dadas = Math.max(0, previstas - rng.inteiro(0, 3));
  const taxa = limitar(falta + rng.gauss(0, 0.015), 0, 1);
  const faltas = Math.min(dadas, Math.max(0, Math.round(dadas * taxa)));

  let recuperacao: number | null = null;
  if (nota < 6 && ordem < cenario.lancados && rng.proximo() < 0.35) {
    recuperacao = umaCasa(Math.min(10, nota + rng.uniforme(1.0, 2.8)));
  }
  if (NOTAS_PENDENTES.has(`${sufixo}|${codigo}`) && ordem === cenario.lancados) {
    nota = null;
    recuperacao = null;
  }
  return { matricula, disciplina: codigo, periodo: ordem, nota, recuperacao, faltas, aulasDadas: dadas, aulasPrevistas: previstas };
}
