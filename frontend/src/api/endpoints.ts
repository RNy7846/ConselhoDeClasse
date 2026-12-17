import { api, baixar } from "./cliente";
import type {
  AcaoAuditoria,
  Configuracao,
  Conselho,
  ConselhoDetalhe,
  Curso,
  Disciplina,
  Encaminhamento,
  EncaminhamentoIn,
  EncaminhamentoLista,
  EncaminhamentoPatch,
  EscopoIn,
  FichaAluno,
  Memoria,
  OrdemPauta,
  PaginaAuditoria,
  PainelTurma,
  Pauta,
  Perfil,
  Periodo,
  Recorte,
  Simulacao,
  StatusConselho,
  StatusEncaminhamento,
  SyncJob,
  SyncStatus,
  TipoSync,
  TokenOut,
  Turma,
  Usuario,
  VisaoGeral,
} from "./tipos";

type Sinal = { sinal?: AbortSignal };

export const auth = {
  login: (email: string, senha: string) =>
    api<TokenOut>("/auth/login", { metodo: "POST", corpo: { email, senha } }),
  eu: (o: Sinal = {}) => api<Usuario>("/auth/me", { sinal: o.sinal }),
  trocarSenha: (senha_atual: string, nova_senha: string) =>
    api<TokenOut>("/auth/trocar-senha", { metodo: "POST", corpo: { senha_atual, nova_senha } }),
};

export const catalogo = {
  anos: (o: Sinal = {}) => api<number[]>("/catalogo/anos", { sinal: o.sinal }),
  cursos: (o: Sinal = {}) => api<Curso[]>("/catalogo/cursos", { sinal: o.sinal }),
  periodos: (ano_letivo?: number, o: Sinal = {}) =>
    api<Periodo[]>("/catalogo/periodos", { params: { ano_letivo }, sinal: o.sinal }),
  turmas: (ano_letivo?: number, o: Sinal = {}) =>
    api<Turma[]>("/catalogo/turmas", { params: { ano_letivo }, sinal: o.sinal }),
  disciplinas: (turma_id?: number, o: Sinal = {}) =>
    api<Disciplina[]>("/catalogo/disciplinas", { params: { turma_id }, sinal: o.sinal }),
};

export const configuracao = {
  obter: (o: Sinal = {}) => api<Configuracao>("/configuracao", { sinal: o.sinal }),
  salvar: (dados: Configuracao) =>
    api<Configuracao>("/configuracao", { metodo: "PUT", corpo: dados }),
};

export interface NovaSync {
  tipo: TipoSync;
  ano_letivo?: number;
  periodos?: number[];
  turmas?: string[];
  credenciais: { usuario: string; senha: string };
}

export const sync = {
  status: (o: Sinal = {}) => api<SyncStatus>("/sync/status", { sinal: o.sinal }),
  listar: (limite = 50, o: Sinal = {}) =>
    api<SyncJob[]>("/sync", { params: { limite }, sinal: o.sinal }),
  obter: (id: string) => api<SyncJob>(`/sync/${id}`),
  iniciar: (dados: NovaSync) => api<SyncJob>("/sync", { metodo: "POST", corpo: dados }),
  cancelar: (id: string) => api<SyncJob>(`/sync/${id}/cancelar`, { metodo: "POST" }),
};

export interface FiltroPainel {
  ano_letivo?: number;
  periodo?: number;
  recorte?: Recorte;
  curso_id?: number;
  disciplina_id?: number;
}

export const painel = {
  visaoGeral: (f: FiltroPainel, o: Sinal = {}) =>
    api<VisaoGeral>("/painel/visao-geral", {
      params: { ano_letivo: f.ano_letivo, periodo: f.periodo, recorte: f.recorte, curso_id: f.curso_id },
      sinal: o.sinal,
    }),
  turma: (turmaId: number, f: FiltroPainel, o: Sinal = {}) =>
    api<PainelTurma>(`/painel/turmas/${turmaId}`, {
      params: { periodo: f.periodo, recorte: f.recorte, disciplina_id: f.disciplina_id },
      sinal: o.sinal,
    }),
  aluno: (alunoId: number, turma_id?: number, ano_letivo?: number, o: Sinal = {}) =>
    api<FichaAluno>(`/painel/alunos/${alunoId}`, { params: { turma_id, ano_letivo }, sinal: o.sinal }),
  simular: (dados: {
    aluno_id: number;
    turma_id: number;
    disciplina_id: number;
    notas_hipoteticas: Record<string, number>;
  }) => api<Simulacao>("/painel/simulador", { metodo: "POST", corpo: dados }),
};

export const conselhos = {
  listar: (f: { turma_id?: number; ano_letivo?: number } = {}, o: Sinal = {}) =>
    api<Conselho[]>("/conselhos", { params: f, sinal: o.sinal }),
  obter: (id: number, o: Sinal = {}) => api<ConselhoDetalhe>(`/conselhos/${id}`, { sinal: o.sinal }),
  criar: (dados: { turma_id: number; periodo_id: number; data_reuniao?: string | null }) =>
    api<ConselhoDetalhe>("/conselhos", { metodo: "POST", corpo: dados }),
  atualizar: (
    id: number,
    dados: Partial<{ status: StatusConselho; data_reuniao: string | null; observacoes_gerais: string | null }>,
  ) => api<ConselhoDetalhe>(`/conselhos/${id}`, { metodo: "PATCH", corpo: dados }),
  pauta: (id: number, ordem: OrdemPauta, o: Sinal = {}) =>
    api<Pauta>(`/conselhos/${id}/pauta`, { params: { ordem }, sinal: o.sinal }),
  memoria: (id: number, o: Sinal = {}) => api<Memoria>(`/conselhos/${id}/memoria`, { sinal: o.sinal }),
  criarEncaminhamento: (conselhoId: number, dados: EncaminhamentoIn) =>
    api<Encaminhamento>(`/conselhos/${conselhoId}/encaminhamentos`, { metodo: "POST", corpo: dados }),
};

export const encaminhamentos = {
  listar: (f: FiltroEncaminhamentos = {}, o: Sinal = {}) =>
    api<EncaminhamentoLista[]>("/encaminhamentos", { params: f, sinal: o.sinal }),
  atualizar: (id: number, dados: EncaminhamentoPatch) =>
    api<Encaminhamento>(`/encaminhamentos/${id}`, { metodo: "PATCH", corpo: dados }),
  excluir: (id: number) => api<void>(`/encaminhamentos/${id}`, { metodo: "DELETE" }),
};

export type FiltroEncaminhamentos = {
  status?: StatusEncaminhamento[];
  turma_id?: number;
  aluno_id?: number;
  ano_letivo?: number;
  apenas_vencidos?: boolean;
};

export interface DadosConvocacao {
  turma_id?: number;
  data: string;
  horario: string;
  local: string;
  assinatura: string;
  cargo: string;
  mensagem?: string | null;
  incluir_pontos: boolean;
}

export type FormatoPlanilha = "xlsx" | "csv";

/** Documentos com dados nominais: cada download é registrado na auditoria (LGPD). */
export const exportacoes = {
  dossieTurma: (turmaId: number, f: FiltroPainel) =>
    baixar(`/exportacoes/turmas/${turmaId}/dossie.pdf`, { params: { periodo: f.periodo, recorte: f.recorte } }),
  planilhaTurma: (turmaId: number, formato: FormatoPlanilha, f: FiltroPainel) =>
    baixar(`/exportacoes/turmas/${turmaId}/planilha.${formato}`, {
      params: { periodo: f.periodo, recorte: f.recorte },
    }),
  ataConselho: (conselhoId: number) => baixar(`/exportacoes/conselhos/${conselhoId}/ata.pdf`),
  fichaAluno: (alunoId: number, turma_id?: number, ano_letivo?: number) =>
    baixar(`/exportacoes/alunos/${alunoId}/ficha.pdf`, { params: { turma_id, ano_letivo } }),
  convocacao: (alunoId: number, dados: DadosConvocacao) =>
    baixar(`/exportacoes/alunos/${alunoId}/convocacao.pdf`, { metodo: "POST", corpo: dados }),
  encaminhamentos: (formato: FormatoPlanilha, f: FiltroEncaminhamentos) =>
    baixar(`/exportacoes/encaminhamentos.${formato}`, { params: f }),
};

export interface UsuarioNovo {
  email: string;
  nome: string;
  perfil: Perfil;
  senha_inicial: string;
  escopos: EscopoIn[];
}

export const usuarios = {
  listar: (o: Sinal = {}) => api<Usuario[]>("/usuarios", { sinal: o.sinal }),
  criar: (dados: UsuarioNovo) => api<Usuario>("/usuarios", { metodo: "POST", corpo: dados }),
  atualizar: (id: number, dados: Partial<{ nome: string; perfil: Perfil; is_active: boolean; escopos: EscopoIn[] }>) =>
    api<Usuario>(`/usuarios/${id}`, { metodo: "PATCH", corpo: dados }),
  definirEscopos: (id: number, escopos: EscopoIn[]) =>
    api<Usuario>(`/usuarios/${id}/escopos`, { metodo: "PUT", corpo: { escopos } }),
  redefinirSenha: (id: number, nova_senha: string) =>
    api<Usuario>(`/usuarios/${id}/redefinir-senha`, { metodo: "POST", corpo: { nova_senha } }),
};

export const auditoria = {
  listar: (
    f: { acao?: AcaoAuditoria[]; usuario_email?: string; apenas_nominais?: boolean; limite?: number; deslocamento?: number },
    o: Sinal = {},
  ) => api<PaginaAuditoria>("/auditoria", { params: f, sinal: o.sinal }),
};
