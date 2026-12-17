// Leitura de um JSON aberto pelo usuário: valida tudo e monta um objeto limpo (só campos
// conhecidos), com mensagens de erro em português que dizem onde está o problema.

import { FORMATO, VERSAO, type Aluno, type DadosSige, type Disciplina, type Periodo, type Registro, type Turma } from "./modelo";

export class ErroDados extends Error {
  override name = "ErroDados";
}

export const TAMANHO_MAXIMO_ARQUIVO = 50 * 1024 * 1024;

type Obj = Record<string, unknown>;

function objeto(v: unknown, onde: string): Obj {
  if (!v || typeof v !== "object" || Array.isArray(v)) throw new ErroDados(`${onde}: esperado um objeto.`);
  return v as Obj;
}

function lista(v: unknown, onde: string, maximo: number): unknown[] {
  if (!Array.isArray(v)) throw new ErroDados(`${onde}: esperada uma lista.`);
  if (v.length > maximo) throw new ErroDados(`${onde}: mais de ${maximo} itens.`);
  return v;
}

function texto(v: unknown, onde: string, maximo = 200): string {
  if (typeof v !== "string" || !v.trim()) throw new ErroDados(`${onde}: texto obrigatório.`);
  if (v.length > maximo) throw new ErroDados(`${onde}: texto longo demais.`);
  return v.trim();
}

function textoOuNulo(v: unknown, onde: string, maximo = 200): string | null {
  return v === null || v === undefined || v === "" ? null : texto(v, onde, maximo);
}

function inteiro(v: unknown, onde: string, min: number, max: number): number {
  if (typeof v !== "number" || !Number.isInteger(v) || v < min || v > max) {
    throw new ErroDados(`${onde}: esperado um número inteiro entre ${min} e ${max}.`);
  }
  return v;
}

function inteiroOuNulo(v: unknown, onde: string, min: number, max: number): number | null {
  return v === null || v === undefined ? null : inteiro(v, onde, min, max);
}

function notaOuNula(v: unknown, onde: string): number | null {
  if (v === null || v === undefined) return null;
  if (typeof v !== "number" || !Number.isFinite(v) || v < 0 || v > 10) throw new ErroDados(`${onde}: nota deve estar entre 0 e 10.`);
  return v;
}

function booleano(v: unknown, onde: string): boolean {
  if (typeof v !== "boolean") throw new ErroDados(`${onde}: esperado verdadeiro ou falso.`);
  return v;
}

/** Converte o texto de um arquivo .json no formato do painel (lança ErroDados se algo estiver errado). */
export function lerDados(conteudo: string): DadosSige {
  let bruto: unknown;
  try {
    bruto = JSON.parse(conteudo);
  } catch {
    throw new ErroDados("O arquivo não é um JSON válido.");
  }
  const raiz = objeto(bruto, "Arquivo");
  if (raiz.formato !== FORMATO) throw new ErroDados("Este arquivo não foi gerado pelo Painel Pedagógico.");
  if (typeof raiz.versao !== "number") throw new ErroDados("Arquivo sem número de versão.");
  if (raiz.versao > VERSAO) throw new ErroDados("Arquivo de uma versão mais nova do painel. Atualize a página (Ctrl+F5).");
  if (raiz.versao !== VERSAO) throw new ErroDados(`Versão ${raiz.versao} do arquivo não é suportada.`);
  if (raiz.origem !== "exemplo" && raiz.origem !== "sige") throw new ErroDados("Origem dos dados desconhecida.");
  const geradoEm = texto(raiz.geradoEm, "Data de geração", 40);
  if (Number.isNaN(Date.parse(geradoEm))) throw new ErroDados("Data de geração inválida.");

  const periodos: Periodo[] = lista(raiz.periodos, "Períodos", 12).map((p, i) => {
    const o = objeto(p, `Período ${i + 1}`);
    return {
      ordem: inteiro(o.ordem, `Período ${i + 1}, ordem`, 1, 12),
      nome: texto(o.nome, `Período ${i + 1}, nome`, 60),
      encerrado: booleano(o.encerrado, `Período ${i + 1}, encerrado`),
    };
  });
  if (!periodos.length) throw new ErroDados("O arquivo não tem nenhum período.");
  if (new Set(periodos.map((p) => p.ordem)).size !== periodos.length) throw new ErroDados("Períodos repetidos.");
  periodos.sort((a, b) => a.ordem - b.ordem);
  const ordens = new Set(periodos.map((p) => p.ordem));

  const codigosTurma = new Set<string>();
  const turmas: Turma[] = lista(raiz.turmas, "Turmas", 300).map((t, ti) => {
    const o = objeto(t, `Turma ${ti + 1}`);
    const nome = texto(o.nome, `Turma ${ti + 1}, nome`, 120);
    const onde = `Turma "${nome}"`;
    const codigo = texto(o.codigo, `${onde}, código`, 60);
    if (codigosTurma.has(codigo)) throw new ErroDados(`${onde}: código repetido.`);
    codigosTurma.add(codigo);

    const disciplinas: Disciplina[] = lista(o.disciplinas, `${onde}, disciplinas`, 60).map((d, di) => {
      const od = objeto(d, `${onde}, disciplina ${di + 1}`);
      const ondeD = `${onde}, disciplina ${di + 1}`;
      return {
        codigo: texto(od.codigo, `${ondeD}, código`, 60),
        nome: texto(od.nome, `${ondeD}, nome`, 120),
        area: textoOuNulo(od.area, `${ondeD}, área`, 120),
        professor: textoOuNulo(od.professor, `${ondeD}, professor`, 200),
        cargaHorariaAnual: inteiroOuNulo(od.cargaHorariaAnual, `${ondeD}, carga horária`, 0, 2000),
      };
    });
    const codigosDisc = new Set(disciplinas.map((d) => d.codigo));
    if (codigosDisc.size !== disciplinas.length) throw new ErroDados(`${onde}: disciplinas repetidas.`);

    const alunos: Aluno[] = lista(o.alunos, `${onde}, alunos`, 300).map((a, ai) => {
      const oa = objeto(a, `${onde}, aluno ${ai + 1}`);
      const ondeA = `${onde}, aluno ${ai + 1}`;
      return {
        matricula: texto(oa.matricula, `${ondeA}, matrícula`, 40),
        nome: texto(oa.nome, `${ondeA}, nome`, 200),
        nomeSocial: textoOuNulo(oa.nomeSocial, `${ondeA}, nome social`, 200),
        numeroChamada: inteiroOuNulo(oa.numeroChamada, `${ondeA}, número de chamada`, 0, 999),
        ativo: booleano(oa.ativo, `${ondeA}, ativo`),
        situacao: texto(oa.situacao, `${ondeA}, situação`, 60),
      };
    });
    const matriculas = new Set(alunos.map((a) => a.matricula));
    if (matriculas.size !== alunos.length) throw new ErroDados(`${onde}: matrículas repetidas.`);

    const vistos = new Set<string>();
    const maxRegistros = Math.max(1, alunos.length * disciplinas.length * periodos.length);
    const registros: Registro[] = lista(o.registros, `${onde}, registros`, maxRegistros).map((r, ri) => {
      const or = objeto(r, `${onde}, registro ${ri + 1}`);
      const ondeR = `${onde}, registro ${ri + 1}`;
      const registro: Registro = {
        matricula: texto(or.matricula, `${ondeR}, matrícula`, 40),
        disciplina: texto(or.disciplina, `${ondeR}, disciplina`, 60),
        periodo: inteiro(or.periodo, `${ondeR}, período`, 1, 12),
        nota: notaOuNula(or.nota, ondeR),
        recuperacao: notaOuNula(or.recuperacao, `${ondeR}, recuperação`),
        faltas: inteiro(or.faltas, `${ondeR}, faltas`, 0, 2000),
        aulasDadas: inteiroOuNulo(or.aulasDadas, `${ondeR}, aulas dadas`, 0, 2000),
        aulasPrevistas: inteiroOuNulo(or.aulasPrevistas, `${ondeR}, aulas previstas`, 0, 2000),
      };
      if (!matriculas.has(registro.matricula)) throw new ErroDados(`${ondeR}: aluno não está na turma.`);
      if (!codigosDisc.has(registro.disciplina)) throw new ErroDados(`${ondeR}: disciplina desconhecida.`);
      if (!ordens.has(registro.periodo)) throw new ErroDados(`${ondeR}: período desconhecido.`);
      const chave = `${registro.matricula}|${registro.disciplina}|${registro.periodo}`;
      if (vistos.has(chave)) throw new ErroDados(`${ondeR}: lançamento repetido.`);
      vistos.add(chave);
      return registro;
    });

    return {
      codigo,
      nome,
      serie: textoOuNulo(o.serie, `${onde}, série`, 60),
      turno: textoOuNulo(o.turno, `${onde}, turno`, 60),
      curso: textoOuNulo(o.curso, `${onde}, curso`, 200),
      disciplinas,
      alunos,
      registros,
      avisos: lista(o.avisos ?? [], `${onde}, avisos`, 50).map((a, i) => texto(a, `${onde}, aviso ${i + 1}`, 500)),
    };
  });

  return {
    formato: FORMATO,
    versao: VERSAO,
    origem: raiz.origem,
    geradoEm,
    escola: textoOuNulo(raiz.escola, "Escola", 200),
    anoLetivo: inteiro(raiz.anoLetivo, "Ano letivo", 2000, 2100),
    periodos,
    turmas,
  };
}
