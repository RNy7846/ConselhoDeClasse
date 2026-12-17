/**
 * Coleta automática das notas pela tela Mapa de Notas do SIGE.
 *
 * Para cada oferta do ano letivo, cada turma e cada período já iniciado, baixa o relatório em
 * planilha (todas as disciplinas da turma de uma vez) e monta os dados do painel. O relatório
 * traz número de chamada, nome e a nota de cada disciplina, em blocos de algumas disciplinas
 * ("Alunos / Disciplinas" no começo de cada bloco). Não traz faltas nem matrícula.
 * Tudo fica só na memória da aba.
 */

import { FORMATO, VERSAO, type Aluno, type DadosSige, type Disciplina, type Periodo, type Registro, type Turma } from "../dados/modelo";
import { lerDados } from "../dados/validar";
import { ErroSige, type PaginaSige } from "./cliente";
import {
  CAMINHO_MAPA_NOTAS,
  caminhoOfertas,
  caminhoPeriodos,
  caminhoRelatorio,
  caminhoTurmas,
  lerContexto,
  pesquisar,
  type ContextoMapaNotas,
  type Opcao,
  type Pedinte,
} from "./mapaNotas";
import { ehTelaLogin } from "./paginas";
import { ErroXls, ehXls, lerXls, type Aba, type Celula } from "./xls";

// ------------------------------------------------------------------ leitura do relatório

export interface EstudanteRelatorio {
  numero: number | null;
  nome: string;
  notas: Map<string, number>; // disciplina → nota
  marcas: Set<string>; // textos no lugar da nota ("TR", "-"…)
}

export interface RelatorioNotas {
  escola: string | null;
  disciplinas: string[];
  estudantes: EstudanteRelatorio[];
}

const CABECALHO = /^alunos?\s*\/\s*disciplinas?$/i;
const NUMERO = /^\d+(?:[.,]\d+)?$/;
const CHAMADA = /^\d{1,3}$/;

const textoCelula = (c: Celula | undefined): string =>
  typeof c === "string" ? c.replace(/\s+/g, " ").trim() : typeof c === "number" && Number.isFinite(c) ? String(c) : "";

/** Nome sem acentos, em maiúsculas e com espaços simples: liga o mesmo estudante entre relatórios. */
export const chaveNome = (nome: string) =>
  nome
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toUpperCase()
    .replace(/\s+/g, " ")
    .trim();

/** Lê o relatório do Mapa de Notas: escola, disciplinas e, para cada estudante, as notas. */
export function lerRelatorioNotas(abas: readonly Aba[]): RelatorioNotas {
  let escola: string | null = null;
  const disciplinas: string[] = [];
  const estudantes = new Map<string, EstudanteRelatorio>();

  for (const aba of abas) {
    let colunaChamada = -1;
    let colunas: { coluna: number; nome: string }[] = [];
    for (const linha of aba.linhas) {
      const textos = linha.map(textoCelula);
      if (escola === null) {
        for (const t of textos) {
          const m = /^escola\s*:\s*(?:\d+\s*-\s*)?(.+)$/i.exec(t);
          if (m?.[1]) escola = m[1].trim().slice(0, 200);
        }
      }

      // Começo de um bloco: "Alunos / Disciplinas" e, à direita, uma disciplina por coluna.
      const inicio = textos.findIndex((t) => CABECALHO.test(t));
      if (inicio >= 0) {
        colunaChamada = inicio;
        colunas = textos.map((nome, coluna) => ({ coluna, nome })).filter((d) => d.coluna > inicio && d.nome !== "");
        for (const { nome } of colunas) if (!disciplinas.includes(nome)) disciplinas.push(nome);
        continue;
      }
      if (colunaChamada < 0 || !colunas.length) continue;

      // Linha de estudante: número de chamada e nome antes da primeira disciplina.
      const chamada = textos[colunaChamada] ?? "";
      if (!CHAMADA.test(chamada)) continue;
      const primeira = colunas[0]?.coluna ?? textos.length;
      const nome = textos.slice(colunaChamada + 1, primeira).find((t) => t !== "" && !NUMERO.test(t));
      if (!nome) continue;
      const numero = Number(chamada);
      const chave = `${numero}|${chaveNome(nome)}`;
      let estudante = estudantes.get(chave);
      if (!estudante) {
        estudante = { numero, nome: nome.slice(0, 200), notas: new Map(), marcas: new Set() };
        estudantes.set(chave, estudante);
      }
      for (const { coluna, nome: disciplina } of colunas) {
        const celula = linha[coluna];
        if (typeof celula === "number" && Number.isFinite(celula)) {
          estudante.notas.set(disciplina, celula);
          continue;
        }
        const t = textoCelula(celula);
        if (!t) continue;
        if (NUMERO.test(t)) estudante.notas.set(disciplina, Number(t.replace(",", ".")));
        else estudante.marcas.add(t.slice(0, 30));
      }
    }
  }
  return { escola, disciplinas, estudantes: [...estudantes.values()] };
}

// ------------------------------------------------------------------ ofertas, turmas e períodos

/** Ofertas do AEE (atendimento educacional especializado) não têm notas no Mapa de Notas. */
export const ehOfertaAee = (rotulo: string) => rotulo.split("|").some((parte) => /^aee$/i.test(parte.trim()));

export interface NomeTurma {
  nome: string;
  serie: string | null;
  turno: string | null;
  curso: string | null;
}

/** "1ª Série| Ensino Médio | Regular | Integral (45h)" + "A" → "1ª Série A" (turno Integral (45h)). */
export function nomearTurma(oferta: string, turma: string): NomeTurma {
  const [serie = "", , modalidade = "", ultima = ""] = oferta.split("|").map((p) => p.replace(/\s+/g, " ").trim());
  const profissional = /profissional/i.test(modalidade);
  const curso = profissional && ultima ? ultima : null;
  const base = [serie || oferta.trim(), turma.trim()].filter(Boolean).join(" ");
  return {
    nome: (curso ? `${base} - ${curso}` : base).slice(0, 120),
    serie: serie || null,
    turno: !profissional && ultima ? ultima.slice(0, 60) : null,
    curso: curso?.slice(0, 120) ?? null,
  };
}

const DATA = /(\d{2})\/(\d{2})\/(\d{4})/g;

export interface PeriodoSige extends Periodo {
  valor: string; // código do período no SIGE
  iniciado: boolean;
}

/** Períodos 1 a 4 da lista do SIGE ("1º Período - 03/02/2026 - 30/04/2026"); Recuperação e médias ficam de fora. */
export function periodosDoSige(opcoes: readonly Opcao[], hoje: Date): PeriodoSige[] {
  const dia = (d: string, m: string, a: string, fimDoDia = false) =>
    fimDoDia ? new Date(Number(a), Number(m) - 1, Number(d), 23, 59, 59) : new Date(Number(a), Number(m) - 1, Number(d));
  return opcoes
    .filter((o) => /^[1-4]$/.test(o.valor))
    .map((o) => {
      const datas = [...o.texto.matchAll(DATA)];
      const inicio = datas[0] ? dia(datas[0][1] ?? "", datas[0][2] ?? "", datas[0][3] ?? "") : null;
      const fim = datas[1] ? dia(datas[1][1] ?? "", datas[1][2] ?? "", datas[1][3] ?? "", true) : null;
      const nome = o.texto.split(/\s+-\s+|\s+\d{2}\//)[0]?.trim() || `${o.valor}º Período`;
      return {
        valor: o.valor,
        ordem: Number(o.valor),
        nome: nome.slice(0, 60),
        encerrado: fim ? fim < hoje : false,
        iniciado: inicio ? inicio <= hoje : true,
      };
    })
    .sort((a, b) => a.ordem - b.ordem);
}

// ------------------------------------------------------------------ montagem dos dados

const INATIVO = /transf|remanej|abandon|desist|evad|cancel|falec|^(?:tr|tf|rm|ab|ev|dc|ds)$/i;

class MontagemTurma {
  readonly alunos: (Aluno & { chave: string })[] = [];
  readonly disciplinas = new Map<string, Disciplina>();
  readonly registros = new Map<string, Registro>();
  readonly marcas = new Set<string>();
  readonly avisos: string[] = [];
  readonly codigo: string;
  #foraDaFaixa = 0;

  constructor(codigo: string) {
    this.codigo = codigo;
  }

  #disciplina(nome: string): string {
    const codigo = chaveNome(nome).slice(0, 60);
    if (!this.disciplinas.has(codigo)) {
      this.disciplinas.set(codigo, { codigo, nome: nome.slice(0, 120), area: null, professor: null, cargaHorariaAnual: null });
    }
    return codigo;
  }

  juntar(relatorio: RelatorioNotas, periodo: number): void {
    for (const nome of relatorio.disciplinas) this.#disciplina(nome);
    const repetidos = new Set<string>();
    const vistos = new Set<string>();
    for (const e of relatorio.estudantes) {
      const k = chaveNome(e.nome);
      if (vistos.has(k)) repetidos.add(k);
      vistos.add(k);
    }
    for (const e of relatorio.estudantes) {
      const chave = chaveNome(e.nome);
      // O mesmo estudante em outro período: pelo nome; com nomes repetidos na turma, pelo nome e pelo número.
      const mesmos = this.alunos.filter((a) => a.chave === chave);
      let aluno = mesmos.length === 1 && !repetidos.has(chave) ? mesmos[0] : mesmos.find((a) => a.numeroChamada === e.numero);
      if (!aluno) {
        aluno = {
          chave,
          matricula: `${this.codigo}-${String(this.alunos.length + 1).padStart(3, "0")}`,
          nome: e.nome,
          nomeSocial: null,
          numeroChamada: e.numero,
          ativo: true,
          situacao: "Ativa",
        };
        this.alunos.push(aluno);
      }
      for (const marca of e.marcas) {
        this.marcas.add(marca);
        if (INATIVO.test(marca)) {
          aluno.ativo = false;
          aluno.situacao = marca.slice(0, 60);
        }
      }
      for (const [nomeDisciplina, nota] of e.notas) {
        const codigo = this.#disciplina(nomeDisciplina);
        if (nota < 0 || nota > 10) {
          this.#foraDaFaixa++;
          continue;
        }
        this.registros.set(`${aluno.matricula}|${codigo}|${periodo}`, {
          matricula: aluno.matricula,
          disciplina: codigo,
          periodo,
          nota,
          recuperacao: null,
          faltas: 0,
          aulasDadas: null,
          aulasPrevistas: null,
        });
      }
    }
  }

  montar(nome: NomeTurma): Turma {
    const avisos = [...this.avisos];
    avisos.push("O Mapa de Notas do SIGE não traz faltas nem aulas dadas: a frequência desta turma fica em branco.");
    const outras = [...this.marcas].filter((m) => !INATIVO.test(m));
    if (outras.length) avisos.push(`No lugar de algumas notas o SIGE mostra: ${outras.slice(0, 8).join(", ")}. Elas contam como nota não lançada.`);
    if (this.#foraDaFaixa) avisos.push(`${this.#foraDaFaixa} nota(s) fora da faixa de 0 a 10 foram ignoradas.`);
    return {
      codigo: this.codigo,
      ...nome,
      disciplinas: [...this.disciplinas.values()],
      alunos: this.alunos.map(({ chave: _chave, ...aluno }) => aluno),
      registros: [...this.registros.values()],
      avisos: avisos.slice(0, 50).map((a) => a.slice(0, 500)),
    };
  }
}

// ------------------------------------------------------------------ coleta

export interface ProgressoColeta {
  etapa: string;
  feitos: number;
  total: number;
  turmasLidas: number;
  totalTurmas: number;
}

export interface OpcoesColeta {
  aoAvancar?: (progresso: ProgressoColeta, parcial: DadosSige | null) => void;
  ativa?: () => boolean; // falso quando o usuário saiu: a coleta para no pedido seguinte
  hoje?: Date;
}

export class ColetaInterrompida extends Error {}

const sessaoExpirada = () => new ErroSige("sessao_expirada", "A sessão do SIGE expirou. Entre de novo para continuar.");

/** Valida os dados como se viessem de um arquivo: só passa o que o painel sabe mostrar. */
function validar(dados: DadosSige): DadosSige {
  return lerDados(JSON.stringify(dados));
}

/** Percorre o Mapa de Notas (a página já aberta) e devolve os dados de todas as turmas do ano letivo. */
export async function coletarNotas(cliente: Pedinte, pagina: PaginaSige, opcoes: OpcoesColeta = {}): Promise<DadosSige> {
  const hoje = opcoes.hoje ?? new Date();
  const ativa = opcoes.ativa ?? (() => true);
  const ctx: ContextoMapaNotas | null = lerContexto(pagina);
  if (!ctx) throw new Error("Não achei o código da escola ou o ano letivo na tela Mapa de Notas do SIGE.");

  const progresso: ProgressoColeta = { etapa: "Lendo ofertas e períodos", feitos: 0, total: 2, turmasLidas: 0, totalTurmas: 0 };
  const avisar = (parcial: DadosSige | null = null) => opcoes.aoAvancar?.({ ...progresso }, parcial);
  const consultar = async (caminho: string) => {
    if (!ativa()) throw new ColetaInterrompida();
    const r = await pesquisar(cliente, caminho);
    progresso.feitos++;
    return r;
  };

  avisar();
  const ofertas = (await consultar(caminhoOfertas(ctx))).opcoes.filter((o) => !ehOfertaAee(o.texto));
  const periodos = periodosDoSige((await consultar(caminhoPeriodos(ctx))).opcoes, hoje);
  if (!periodos.length) throw new Error("O SIGE não listou os períodos do ano letivo no Mapa de Notas.");
  const aBuscar = periodos.filter((p) => p.iniciado);

  progresso.total += ofertas.length;
  progresso.etapa = "Lendo as turmas de cada oferta";
  avisar();
  const turmas: { oferta: Opcao; turma: Opcao }[] = [];
  const codigos = new Set<string>();
  for (const oferta of ofertas) {
    for (const turma of (await consultar(caminhoTurmas(oferta.valor))).opcoes) {
      if (codigos.has(turma.valor)) continue; // a mesma turma em duas ofertas: lê uma vez só
      codigos.add(turma.valor);
      turmas.push({ oferta, turma });
    }
    avisar();
  }
  progresso.totalTurmas = turmas.length;
  progresso.total += turmas.length * aBuscar.length;

  const dados: DadosSige = {
    formato: FORMATO,
    versao: VERSAO,
    origem: "sige",
    geradoEm: hoje.toISOString(),
    escola: null,
    anoLetivo: Number(ctx.ano),
    periodos: periodos.map(({ ordem, nome, encerrado }) => ({ ordem, nome, encerrado })),
    turmas: [],
  };
  const nomesUsados = new Set<string>();
  let semNotas = 0;

  for (const { oferta, turma } of turmas) {
    const nome = nomearTurma(oferta.texto, turma.texto);
    const montagem = new MontagemTurma(turma.valor);
    for (const periodo of aBuscar) {
      if (!ativa()) throw new ColetaInterrompida();
      progresso.etapa = `${nome.nome} · ${periodo.nome}`;
      avisar();
      const caminho = caminhoRelatorio(ctx, { turma: turma.valor, periodo: periodo.valor, formato: "xls" });
      try {
        const p = await cliente.pedir({ metodo: "GET", caminho, referencia: CAMINHO_MAPA_NOTAS, binario: true });
        const bytes = p.bytes ?? new TextEncoder().encode(p.html);
        if (!ehXls(bytes) && ehTelaLogin(p.html)) throw sessaoExpirada();
        if (p.status >= 400) montagem.avisos.push(`${periodo.nome}: o SIGE respondeu com erro (HTTP ${p.status}).`);
        else if (!bytes.length) montagem.avisos.push(`${periodo.nome}: o SIGE não gerou o relatório.`);
        else if (!ehXls(bytes)) montagem.avisos.push(`${periodo.nome}: o relatório não veio como planilha.`);
        else {
          const relatorio = lerRelatorioNotas(lerXls(bytes));
          dados.escola ??= relatorio.escola;
          montagem.juntar(relatorio, periodo.ordem);
        }
      } catch (e) {
        if (e instanceof ErroSige && e.codigo === "sessao_expirada") throw e;
        if (e instanceof ColetaInterrompida) throw e;
        const motivo = e instanceof ErroXls || e instanceof ErroSige || e instanceof Error ? e.message : "falha desconhecida";
        montagem.avisos.push(`${periodo.nome}: não consegui ler o relatório (${motivo}).`);
      }
      progresso.feitos++;
    }
    progresso.turmasLidas++;
    if (!montagem.alunos.length) {
      semNotas++;
      avisar();
      continue;
    }
    let nomeFinal = nome.nome;
    if (nomesUsados.has(nomeFinal)) nomeFinal = `${nomeFinal} (${turma.texto.trim() || turma.valor})`.slice(0, 120);
    if (nomesUsados.has(nomeFinal)) nomeFinal = `${nome.nome.slice(0, 100)} · ${dados.turmas.length + 1}`;
    nomesUsados.add(nomeFinal);
    dados.turmas.push(montagem.montar({ ...nome, nome: nomeFinal }));
    avisar(validar(dados));
  }

  if (!dados.turmas.length) {
    throw new Error(
      semNotas
        ? `Li ${semNotas} turma(s) no Mapa de Notas, mas nenhuma tinha notas lançadas.`
        : "O Mapa de Notas do SIGE não listou nenhuma turma para o ano letivo.",
    );
  }
  progresso.etapa = "Pronto";
  return validar(dados);
}
