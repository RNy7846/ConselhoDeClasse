import type {
  AcaoAuditoria,
  EficaciaEncaminhamento,
  Perfil,
  Quadrante,
  Semaforo,
  SituacaoMatricula,
  SituacaoSimulacao,
  StatusConselho,
  StatusEncaminhamento,
  StatusSync,
  TipoEncaminhamento,
} from "../api/tipos";

const nf1 = new Intl.NumberFormat("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const nf0 = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 0 });

/** Nota com uma casa decimal ("—" quando ausente). */
export function nota(valor: number | null | undefined): string {
  return valor === null || valor === undefined || Number.isNaN(valor) ? "—" : nf1.format(valor);
}

/** Percentual com uma casa (frequência) ou inteiro. */
export function pct(valor: number | null | undefined, casas: 0 | 1 = 1): string {
  if (valor === null || valor === undefined || Number.isNaN(valor)) return "—";
  return `${casas === 1 ? nf1.format(valor) : nf0.format(valor)}%`;
}

export function inteiro(valor: number | null | undefined): string {
  return valor === null || valor === undefined ? "—" : nf0.format(valor);
}

/** Variação com sinal explícito: +0,4 / −1,2. */
export function variacao(valor: number | null | undefined, sufixo = ""): string {
  if (valor === null || valor === undefined) return "—";
  const sinal = valor > 0.05 ? "+" : valor < -0.05 ? "−" : "±";
  return `${sinal}${nf1.format(Math.abs(valor))}${sufixo}`;
}

export function data(iso: string | null | undefined): string {
  if (!iso) return "—";
  const [a, m, d] = iso.slice(0, 10).split("-");
  return a && m && d ? `${d}/${m}/${a}` : "—";
}

export function dataHora(iso: string | null | undefined): string {
  if (!iso) return "—";
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return "—";
  return dt.toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" });
}

export function duracao(segundos: number | null | undefined): string {
  if (segundos === null || segundos === undefined) return "—";
  if (segundos < 60) return `${nf1.format(segundos)} s`;
  const m = Math.floor(segundos / 60);
  return `${m} min ${Math.round(segundos % 60)} s`;
}

export function hojeIso(): string {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

export const ROTULO_PERFIL: Record<Perfil, string> = {
  gestao: "Gestão",
  coordenacao: "Coordenação",
  professor: "Professor(a)",
};

export const ROTULO_SEMAFORO: Record<Semaforo, string> = {
  vermelho: "Risco alto",
  amarelo: "Atenção",
  verde: "Adequado",
  sem_dados: "Sem dados",
};

export const ROTULO_QUADRANTE: Record<Quadrante, string> = {
  bom_desempenho: "Bom desempenho",
  dificuldade_aprendizagem: "Dificuldade de aprendizagem",
  risco_infrequencia: "Risco por infrequência",
  atencao_frequencia: "Atenção à frequência",
};

export const ROTULO_SIMULACAO: Record<SituacaoSimulacao, string> = {
  aprovado: "Aprovação garantida",
  possivel: "Ainda é possível",
  depende_da_final: "Depende da prova final",
  reprovado: "Reprovação provável",
};

export const ROTULO_SITUACAO: Record<SituacaoMatricula, string> = {
  ativa: "Ativa",
  transferida: "Transferida",
  remanejada: "Remanejada",
  abandono: "Abandono",
  cancelada: "Cancelada",
};

export const ROTULO_STATUS_SYNC: Record<StatusSync, string> = {
  na_fila: "Na fila",
  executando: "Em execução",
  concluida: "Concluída",
  falhou: "Falhou",
  cancelada: "Cancelada",
};

export const ROTULO_STATUS_CONSELHO: Record<StatusConselho, string> = {
  planejado: "Planejado",
  em_andamento: "Em andamento",
  concluido: "Concluído",
};

export const ROTULO_TIPO_ENC: Record<TipoEncaminhamento, string> = {
  convocar_responsaveis: "Convocar responsáveis",
  monitoria: "Monitoria",
  acompanhamento_psicopedagogico: "Acompanhamento psicopedagógico",
  recuperacao_paralela: "Recuperação paralela",
  plano_de_estudos: "Plano de estudos",
  busca_ativa: "Busca ativa",
  rede_de_protecao: "Rede de proteção",
  observacao: "Observação",
  outro: "Outro",
};

export const ROTULO_STATUS_ENC: Record<StatusEncaminhamento, string> = {
  pendente: "Pendente",
  em_andamento: "Em andamento",
  concluido: "Concluído",
  cancelado: "Cancelado",
};

export const ROTULO_EFICACIA: Record<EficaciaEncaminhamento, string> = {
  nao_avaliado: "Não avaliado",
  efetivo: "Efetivo",
  parcialmente_efetivo: "Parcialmente efetivo",
  nao_efetivo: "Não efetivo",
};

export const ROTULO_ACAO: Record<AcaoAuditoria, string> = {
  login_sucesso: "Login",
  login_falha: "Falha de login",
  senha_alterada: "Senha alterada",
  usuario_criado: "Usuário criado",
  usuario_atualizado: "Usuário atualizado",
  usuario_desativado: "Usuário desativado",
  escopo_alterado: "Vínculos alterados",
  configuracao_alterada: "Configuração alterada",
  sync_disparada: "Sincronização disparada",
  sync_cancelada: "Sincronização cancelada",
  sync_finalizada: "Sincronização finalizada",
  exportacao: "Exportação",
  consulta_nominal: "Consulta nominal",
};

export function opcoes<T extends string>(rotulos: Record<T, string>): { valor: T; rotulo: string }[] {
  return (Object.keys(rotulos) as T[]).map((valor) => ({ valor, rotulo: rotulos[valor] }));
}

/** Compara valores possivelmente nulos (nulos sempre ao final). */
export function comparar(a: string | number | null | undefined, b: string | number | null | undefined): number {
  const nuloA = a === null || a === undefined;
  const nuloB = b === null || b === undefined;
  if (nuloA || nuloB) return nuloA === nuloB ? 0 : nuloA ? 1 : -1;
  if (typeof a === "number" && typeof b === "number") return a - b;
  return String(a).localeCompare(String(b), "pt-BR", { sensitivity: "base", numeric: true });
}

/** Gera uma senha forte para cadastro inicial (crypto do navegador). */
export function gerarSenha(tamanho = 14): string {
  const alfabeto = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789";
  const bytes = new Uint32Array(tamanho);
  crypto.getRandomValues(bytes);
  let senha = "";
  for (const b of bytes) senha += alfabeto[b % alfabeto.length];
  // garante as classes exigidas (maiúscula, minúscula, dígito)
  return `${senha.slice(0, -3)}Q7k`;
}
