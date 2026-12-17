// Formato do JSON que o painel mostra e permite baixar/abrir.
// Mínimo necessário para os relatórios pedagógicos (LGPD: sem responsável, endereço, CPF etc.).

export const FORMATO = "sige-painel";
export const VERSAO = 1;

export interface Periodo {
  ordem: number; // 1, 2, 3…
  nome: string; // "1º Bimestre"
  encerrado: boolean;
}

export interface Disciplina {
  codigo: string;
  nome: string;
  area: string | null;
  professor: string | null;
  cargaHorariaAnual: number | null; // em aulas
}

export interface Aluno {
  matricula: string;
  nome: string;
  nomeSocial: string | null; // quando houver, é o nome exibido
  numeroChamada: number | null;
  ativo: boolean; // falso = transferido, remanejado, abandono…
  situacao: string; // rótulo do SIGE ("Ativa", "Transferida"…)
}

export interface Registro {
  matricula: string;
  disciplina: string; // código da disciplina
  periodo: number; // ordem do período
  nota: number | null; // null = não lançada (nunca é zero)
  recuperacao: number | null;
  faltas: number;
  aulasDadas: number | null;
  aulasPrevistas: number | null;
}

export interface Turma {
  codigo: string;
  nome: string;
  serie: string | null;
  turno: string | null;
  curso: string | null;
  disciplinas: Disciplina[];
  alunos: Aluno[];
  registros: Registro[];
  avisos: string[];
}

export interface DadosSige {
  formato: typeof FORMATO;
  versao: typeof VERSAO;
  origem: "exemplo" | "sige";
  geradoEm: string; // ISO 8601
  escola: string | null;
  anoLetivo: number;
  periodos: Periodo[];
  turmas: Turma[];
}

/** Nome a exibir: o nome social, quando informado, substitui o de registro. */
export function nomeExibido(aluno: Pick<Aluno, "nome" | "nomeSocial">): string {
  return aluno.nomeSocial?.trim() || aluno.nome;
}

const INICIO_COMPOSTO = new Set(["maria", "joão", "ana", "josé", "pedro", "luiz", "luís", "carlos", "paulo"]);
const SEGUNDO_NOME = new Set(
  (
    "eduarda clara pedro vitor victor júlia julia beatriz luísa luiza luisa henrique felipe miguel " +
    "fernanda gabriela cecília alice vitória lucas gabriel paulo carlos antônio guilherme eduardo " +
    "sofia heloísa isabel isabela letícia laura lívia rafael arthur davi emanuel francisco augusto " +
    "ricardo cristina helena vitória luíza lúcia gustavo"
  ).split(" "),
);

/** Primeiro nome (do nome exibido) para os textos; "Maria Eduarda" e "João Pedro" ficam juntos. */
export function primeiroNome(aluno: Pick<Aluno, "nome" | "nomeSocial">): string {
  const nome = nomeExibido(aluno);
  const [primeiro = nome, segundo] = nome.split(/\s+/);
  if (segundo && INICIO_COMPOSTO.has(primeiro.toLowerCase()) && SEGUNDO_NOME.has(segundo.toLowerCase())) {
    return `${primeiro} ${segundo}`;
  }
  return primeiro;
}
