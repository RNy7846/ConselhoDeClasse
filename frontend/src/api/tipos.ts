// Espelho dos esquemas Pydantic do backend (app/schemas/*). Datas chegam como string ISO.

export type Perfil = "gestao" | "coordenacao" | "professor";
export type Semaforo = "sem_dados" | "verde" | "amarelo" | "vermelho";
export type Quadrante =
  | "bom_desempenho"
  | "dificuldade_aprendizagem"
  | "risco_infrequencia"
  | "atencao_frequencia";
export type SituacaoSimulacao = "aprovado" | "possivel" | "depende_da_final" | "reprovado";
export type SituacaoMatricula = "ativa" | "transferida" | "remanejada" | "abandono" | "cancelada";
export type Recorte = "acumulado" | "periodo";
export type RegimeLetivo = "bimestral" | "trimestral" | "semestral";
export type TipoSync = "completa" | "incremental";
export type StatusSync = "na_fila" | "executando" | "concluida" | "falhou" | "cancelada";
export type ModoColetor = "mock" | "playwright";
export type StatusConselho = "planejado" | "em_andamento" | "concluido";
export type TipoEncaminhamento =
  | "convocar_responsaveis"
  | "monitoria"
  | "acompanhamento_psicopedagogico"
  | "recuperacao_paralela"
  | "plano_de_estudos"
  | "busca_ativa"
  | "rede_de_protecao"
  | "observacao"
  | "outro";
export type StatusEncaminhamento = "pendente" | "em_andamento" | "concluido" | "cancelado";
export type EficaciaEncaminhamento =
  | "nao_avaliado"
  | "efetivo"
  | "parcialmente_efetivo"
  | "nao_efetivo";
export type OrdemPauta = "risco" | "chamada" | "nome";
export type AcaoAuditoria =
  | "login_sucesso"
  | "login_falha"
  | "senha_alterada"
  | "usuario_criado"
  | "usuario_atualizado"
  | "usuario_desativado"
  | "escopo_alterado"
  | "configuracao_alterada"
  | "sync_disparada"
  | "sync_cancelada"
  | "sync_finalizada"
  | "exportacao"
  | "consulta_nominal";

// ------------------------------------------------------------------ usuários
export interface EscopoIn {
  curso_id?: number | null;
  turma_id?: number | null;
  disciplina_id?: number | null;
}
export interface Escopo {
  id: number;
  curso_id: number | null;
  turma_id: number | null;
  disciplina_id: number | null;
  curso_nome: string | null;
  turma_nome: string | null;
  disciplina_nome: string | null;
}
export interface Usuario {
  id: number;
  email: string;
  nome: string;
  perfil: Perfil;
  is_active: boolean;
  deve_trocar_senha: boolean;
  ultimo_login_em: string | null;
  created_at: string;
  escopos: Escopo[];
}
export interface TokenOut {
  access_token: string;
  token_type: "bearer";
  expires_in: number;
  usuario: Usuario;
}

// ------------------------------------------------------------------ catálogo e config
export interface Curso {
  id: number;
  codigo_sige: string | null;
  nome: string;
}
export interface Periodo {
  id: number;
  ano_letivo: number;
  ordem: number;
  nome: string;
  codigo_sige: string | null;
  data_inicio: string | null;
  data_fim: string | null;
  encerrado: boolean;
}
export interface Turma {
  id: number;
  codigo_sige: string;
  ano_letivo: number;
  nome: string;
  serie: string | null;
  turno: string | null;
  curso_id: number | null;
  curso_nome: string | null;
  ativa: boolean;
}
export interface Disciplina {
  id: number;
  codigo_sige: string;
  nome: string;
  area_conhecimento: string | null;
}
export interface Configuracao {
  nome_instituicao: string | null;
  sige_base_url: string | null;
  regime_letivo: RegimeLetivo;
  numero_periodos: number;
  ano_letivo_atual: number;
  media_minima: number;
  frequencia_minima: number;
  frequencia_alerta: number;
  queda_brusca_limiar: number;
  salto_faltas_pp: number;
  media_minima_final: number;
  peso_media_anual: number;
  persistida?: boolean;
  atualizado_em?: string | null;
}

// ------------------------------------------------------------------ sincronização
export interface EstatisticasSync {
  turmas?: number;
  alunos?: number;
  disciplinas?: number;
  periodos?: number;
  registros?: number;
  avisos?: string[];
  total_avisos?: number;
  duracao_s?: number;
  [chave: string]: unknown;
}
export interface SyncJob {
  id: string;
  tipo: TipoSync;
  status: StatusSync;
  modo_coletor: ModoColetor;
  filtros: { ano_letivo?: number; periodos?: number[] | null; turmas?: string[] | null };
  progresso: number;
  etapa_atual: string | null;
  mensagem_erro: string | null;
  estatisticas: EstatisticasSync | null;
  solicitado_por_nome: string | null;
  created_at: string;
  iniciado_em: string | null;
  finalizado_em: string | null;
  posicao_fila: number | null;
}
export interface SyncStatus {
  modo_coletor: ModoColetor;
  em_execucao: SyncJob | null;
  na_fila: SyncJob[];
  ultima_concluida: SyncJob | null;
}
export interface EventoSync {
  seq: number;
  ts: string;
  tipo: "status" | "progresso" | "log" | "fim";
  job_id: string;
  status: StatusSync;
  progresso: number;
  mensagem: string;
  nivel: "info" | "aviso" | "erro";
  etapa?: string;
  turma?: string;
  disciplina?: string;
  estatisticas?: EstatisticasSync | null;
}

// ------------------------------------------------------------------ painel
export interface ItemRef {
  id: number;
  nome: string;
}
export interface PeriodoRef {
  id: number;
  ordem: number;
  nome: string;
  encerrado: boolean;
}
export interface Parametros {
  media_minima: number;
  frequencia_minima: number;
  frequencia_alerta: number;
  margem_limitrofe: number;
  queda_brusca_limiar: number;
  salto_faltas_pp: number;
  media_minima_final: number;
  peso_media_anual: number;
  numero_periodos: number;
}
export interface ResumoDisciplina {
  media: number | null;
  notas_lancadas: number;
  faltas: number;
  aulas_dadas: number;
  frequencia: number | null;
  limite_faltas: number | null;
  faltas_restantes: number | null;
  faltas_projetadas: number | null;
  semaforo: Semaforo;
  motivos: string[];
}
export interface ResumoAluno {
  media_geral: number | null;
  frequencia_geral: number | null;
  semaforo: Semaforo;
  disciplinas_vermelho: number;
  disciplinas_amarelo: number;
  disciplinas_abaixo_media: number;
  disciplinas_risco_falta: number;
  quadrante: Quadrante | null;
  motivos: string[];
}
export interface AlertaQueda {
  aluno_id: number;
  aluno_nome: string;
  turma_id: number;
  turma_nome: string;
  disciplina_id: number;
  disciplina_nome: string;
  tipo: "nota" | "faltas";
  periodo: number;
  referencia: number;
  atual: number;
  variacao: number;
  descricao: string;
}
export interface Kpis {
  alunos: number;
  vermelho: number;
  amarelo: number;
  verde: number;
  sem_dados: number;
  media_geral: number | null;
  frequencia_geral: number | null;
  percentual_medias_abaixo: number | null;
  alunos_com_queda: number;
  alertas_queda: number;
  notas_pendentes: number;
}
export interface CelulaMapa {
  turma_id: number;
  disciplina_id: number;
  media: number | null;
  alunos_avaliados: number;
  abaixo_media: number;
  percentual_abaixo: number | null;
  frequencia_media: number | null;
}
export interface TurmaResumo {
  turma_id: number;
  nome: string;
  curso_nome: string | null;
  alunos: number;
  vermelho: number;
  amarelo: number;
  verde: number;
  sem_dados: number;
  media_geral: number | null;
  frequencia_geral: number | null;
}
export interface AlunoPrioritario {
  aluno_id: number;
  nome: string;
  turma_id: number;
  turma_nome: string;
  semaforo: Semaforo;
  media_geral: number | null;
  frequencia_geral: number | null;
  disciplinas_vermelho: number;
  motivos: string[];
  quedas: string[];
}
export interface VisaoGeral {
  ano_letivo: number;
  periodos: PeriodoRef[];
  periodo_referencia: number | null;
  recorte: Recorte;
  parametros: Parametros;
  kpis: Kpis;
  mapa_calor: { turmas: ItemRef[]; disciplinas: ItemRef[]; celulas: CelulaMapa[] };
  turmas: TurmaResumo[];
  alunos_prioritarios: AlunoPrioritario[];
  quedas: AlertaQueda[];
}
export interface TurmaInfo {
  id: number;
  nome: string;
  ano_letivo: number;
  serie: string | null;
  turno: string | null;
  curso_nome: string | null;
}
export interface DisciplinaInfo {
  id: number;
  nome: string;
  professor_nome: string | null;
  carga_horaria_anual: number | null;
}
export interface DisciplinaCurta {
  disciplina_id: number;
  media: number | null;
  frequencia: number | null;
  faltas_restantes: number | null;
  semaforo: Semaforo;
}
export interface AlunoLinha {
  aluno_id: number;
  nome: string;
  numero_chamada: number | null;
  matricula_sige: string;
  resumo: ResumoAluno;
  quedas: number;
  disciplinas: DisciplinaCurta[];
}
export interface PontoDispersao {
  aluno_id: number;
  nome: string;
  media: number;
  frequencia: number;
  quadrante: Quadrante;
}
export interface DisciplinaCritica {
  disciplina_id: number;
  nome: string;
  professor_nome: string | null;
  media: number | null;
  percentual_abaixo: number | null;
  abaixo_media: number;
  alunos_avaliados: number;
  frequencia_media: number | null;
  alunos_vermelho: number;
}
export interface PainelTurma {
  turma: TurmaInfo;
  periodos: PeriodoRef[];
  periodo_referencia: number | null;
  recorte: Recorte;
  disciplina_filtro: number | null;
  parametros: Parametros;
  kpis: Kpis;
  disciplinas: DisciplinaInfo[];
  alunos: AlunoLinha[];
  alunos_inativos: { aluno_id: number; nome: string; situacao: SituacaoMatricula }[];
  dispersao: PontoDispersao[];
  quadrantes: Record<Quadrante, number>;
  disciplinas_criticas: DisciplinaCritica[];
  quedas: AlertaQueda[];
}
export interface NotaSimulada {
  periodo: number;
  nota: number;
  hipotetica: boolean;
}
export interface Simulacao {
  notas_consideradas: NotaSimulada[];
  periodos_restantes: number[];
  media_atual: number | null;
  nota_necessaria_restantes: number | null;
  media_projetada: number | null;
  nota_necessaria_final: number | null;
  situacao: SituacaoSimulacao;
  mensagem: string;
  detalhes: string[];
}
export interface Lancamento {
  periodo: number;
  periodo_nome: string;
  nota: number | null;
  nota_recuperacao: number | null;
  nota_efetiva: number | null;
  faltas: number;
  aulas_dadas: number | null;
  aulas_previstas: number | null;
  frequencia: number | null;
  media_turma: number | null;
}
export interface DisciplinaFicha {
  disciplina_id: number;
  nome: string;
  professor_nome: string | null;
  carga_horaria_anual: number | null;
  resumo: ResumoDisciplina;
  lancamentos: Lancamento[];
  quedas: AlertaQueda[];
  simulacao: Simulacao;
}
export interface EncaminhamentoHistorico {
  id: number;
  conselho_id: number;
  turma_nome: string;
  periodo_nome: string;
  tipo: TipoEncaminhamento;
  descricao: string;
  responsavel_nome: string | null;
  prazo: string | null;
  status: StatusEncaminhamento;
  eficacia: EficaciaEncaminhamento;
}
export interface FichaAluno {
  aluno: {
    id: number;
    nome: string;
    nome_civil: string;
    nome_social: string | null;
    matricula_sige: string;
    responsavel_nome: string | null;
  };
  turma: TurmaInfo;
  numero_chamada: number | null;
  situacao: SituacaoMatricula;
  outras_turmas: { turma_id: number; nome: string; situacao: SituacaoMatricula }[];
  periodos: PeriodoRef[];
  periodo_referencia: number | null;
  parametros: Parametros;
  resumo: ResumoAluno;
  disciplinas: DisciplinaFicha[];
  evolucao: {
    periodo: number;
    periodo_nome: string;
    media_aluno: number | null;
    media_turma: number | null;
    frequencia_aluno: number | null;
  }[];
  quedas: AlertaQueda[];
  encaminhamentos: EncaminhamentoHistorico[];
}

// ------------------------------------------------------------------ conselho
export interface Conselho {
  id: number;
  turma: ItemRef;
  periodo: PeriodoRef;
  ano_letivo: number;
  data_reuniao: string | null;
  status: StatusConselho;
  observacoes_gerais: string | null;
  snapshot_id: number | null;
  criado_por_nome: string | null;
  created_at: string;
  updated_at: string;
  total_encaminhamentos: number;
  encaminhamentos_pendentes: number;
}
export interface Encaminhamento {
  id: number;
  conselho_id: number;
  aluno_id: number;
  aluno_nome: string;
  tipo: TipoEncaminhamento;
  descricao: string;
  responsavel_nome: string | null;
  responsavel_id: number | null;
  prazo: string | null;
  status: StatusEncaminhamento;
  eficacia: EficaciaEncaminhamento;
  avaliacao_resultado: string | null;
  criado_por_nome: string | null;
  created_at: string;
  updated_at: string;
}
export interface EncaminhamentoLista extends Encaminhamento {
  turma_id: number;
  turma_nome: string;
  periodo_nome: string;
  ano_letivo: number;
  conselho_status: StatusConselho;
  vencido: boolean;
}
export interface ConselhoDetalhe extends Conselho {
  encaminhamentos: Encaminhamento[];
}
export interface MemoriaAluno {
  aluno_id: number;
  nome: string;
  encaminhamentos: Encaminhamento[];
  antes: ResumoAluno | null;
  agora: ResumoAluno | null;
  variacao_media: number | null;
  variacao_frequencia: number | null;
}
export interface Memoria {
  conselho_anterior: Conselho | null;
  alunos: MemoriaAluno[];
  por_status: Record<StatusEncaminhamento, number>;
  por_eficacia: Record<EficaciaEncaminhamento, number>;
}
export interface DisciplinaPauta {
  disciplina_id: number;
  nome: string;
  media: number | null;
  frequencia: number | null;
  faltas_restantes: number | null;
  semaforo: Semaforo;
  motivos: string[];
}
export interface ItemPauta {
  posicao: number;
  aluno_id: number;
  nome: string;
  numero_chamada: number | null;
  matricula_sige: string;
  resumo: ResumoAluno;
  disciplinas: DisciplinaPauta[];
  quedas: AlertaQueda[];
  encaminhamentos: Encaminhamento[];
  memoria: MemoriaAluno | null;
}
export interface Pauta {
  conselho: Conselho;
  parametros: Parametros;
  periodo_referencia: number;
  base_dados: "atual" | "congelada";
  ordem: OrdemPauta;
  kpis: Kpis;
  itens: ItemPauta[];
}
export interface EncaminhamentoIn {
  aluno_id: number;
  tipo: TipoEncaminhamento;
  descricao: string;
  responsavel_nome?: string | null;
  prazo?: string | null;
  status?: StatusEncaminhamento;
}
export type EncaminhamentoPatch = Partial<{
  tipo: TipoEncaminhamento;
  descricao: string;
  responsavel_nome: string | null;
  prazo: string | null;
  status: StatusEncaminhamento;
  eficacia: EficaciaEncaminhamento;
  avaliacao_resultado: string | null;
}>;

// ------------------------------------------------------------------ auditoria
export interface RegistroAuditoria {
  id: number;
  created_at: string;
  usuario_id: number | null;
  usuario_email: string | null;
  acao: AcaoAuditoria;
  recurso_tipo: string | null;
  recurso_id: string | null;
  contem_dados_nominais: boolean;
  detalhes: Record<string, unknown> | null;
  ip: string | null;
}
export interface PaginaAuditoria {
  total: number;
  itens: RegistroAuditoria[];
}
