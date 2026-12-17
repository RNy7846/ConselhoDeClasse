// Cliente HTTP da API. O token da plataforma fica em sessionStorage (some ao fechar a aba);
// credenciais do SIGE nunca passam por aqui fora do corpo do POST /api/sync.

const CHAVE_TOKEN = "sige-conselho.token";

export interface ErroCampo {
  campo: string;
  mensagem: string;
}

export class ErroApi extends Error {
  readonly status: number;
  readonly codigo: string;
  readonly erros: ErroCampo[];
  readonly extras: Record<string, unknown>;

  constructor(
    status: number,
    mensagem: string,
    codigo = "erro",
    erros: ErroCampo[] = [],
    extras: Record<string, unknown> = {},
  ) {
    super(mensagem);
    this.name = "ErroApi";
    this.status = status;
    this.codigo = codigo;
    this.erros = erros;
    this.extras = extras;
  }

  /** Mensagem de um campo específico (validação 422), se houver. */
  doCampo(campo: string): string | undefined {
    return this.erros.find((e) => e.campo === campo || e.campo.endsWith(`.${campo}`))?.mensagem;
  }
}

let token: string | null = lerTokenSalvo();
let aoPerderSessao: ((mensagem: string) => void) | null = null;

function lerTokenSalvo(): string | null {
  try {
    return typeof sessionStorage === "undefined" ? null : sessionStorage.getItem(CHAVE_TOKEN);
  } catch {
    return null;
  }
}

export function obterToken(): string | null {
  return token;
}

export function definirToken(novo: string | null): void {
  token = novo;
  try {
    if (novo) sessionStorage.setItem(CHAVE_TOKEN, novo);
    else sessionStorage.removeItem(CHAVE_TOKEN);
  } catch {
    /* armazenamento indisponível: o token segue só em memória */
  }
}

export function aoExpirarSessao(callback: ((mensagem: string) => void) | null): void {
  aoPerderSessao = callback;
}

type ValorParam = string | number | boolean | null | undefined;
export type Params = Record<string, ValorParam | ValorParam[]>;

export function montarUrl(caminho: string, params?: Params): string {
  const busca = new URLSearchParams();
  for (const [chave, valor] of Object.entries(params ?? {})) {
    const valores = Array.isArray(valor) ? valor : [valor];
    for (const v of valores) {
      if (v !== undefined && v !== null && v !== "") busca.append(chave, String(v));
    }
  }
  const qs = busca.toString();
  return `/api${caminho}${qs ? `?${qs}` : ""}`;
}

export function cabecalhosAuth(): Record<string, string> {
  return token ? { Authorization: `Bearer ${token}` } : {};
}

interface Opcoes {
  metodo?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  corpo?: unknown;
  params?: Params;
  sinal?: AbortSignal;
}

export async function erroDaResposta(resposta: Response): Promise<ErroApi> {
  let corpo: Record<string, unknown> = {};
  try {
    corpo = (await resposta.json()) as Record<string, unknown>;
  } catch {
    /* corpo vazio ou não-JSON */
  }
  const { detail, codigo, erros, ...extras } = corpo;
  let mensagem = typeof detail === "string" ? detail : "";
  if (!mensagem) {
    mensagem =
      resposta.status >= 500
        ? "O servidor encontrou um erro. Tente novamente em instantes."
        : `Falha na requisição (HTTP ${resposta.status}).`;
  }
  return new ErroApi(
    resposta.status,
    mensagem,
    typeof codigo === "string" ? codigo : "erro",
    Array.isArray(erros) ? (erros as ErroCampo[]) : [],
    extras,
  );
}

async function requisitar(caminho: string, opcoes: Opcoes, aceita: string): Promise<Response> {
  const { metodo = "GET", corpo, params, sinal } = opcoes;
  const cabecalhos: Record<string, string> = { Accept: aceita, ...cabecalhosAuth() };
  if (corpo !== undefined) cabecalhos["Content-Type"] = "application/json";

  let resposta: Response;
  try {
    resposta = await fetch(montarUrl(caminho, params), {
      method: metodo,
      headers: cabecalhos,
      body: corpo === undefined ? undefined : JSON.stringify(corpo),
      signal: sinal,
      credentials: "same-origin",
    });
  } catch (e) {
    if (e instanceof DOMException && e.name === "AbortError") throw e;
    throw new ErroApi(0, "Não foi possível conectar ao servidor. Verifique se a API está no ar.", "rede");
  }

  if (!resposta.ok) {
    const erro = await erroDaResposta(resposta);
    if (resposta.status === 401 && caminho !== "/auth/login" && token) {
      definirToken(null);
      aoPerderSessao?.(erro.message || "Sua sessão expirou. Entre novamente.");
    }
    throw erro;
  }
  return resposta;
}

export async function api<T>(caminho: string, opcoes: Opcoes = {}): Promise<T> {
  const resposta = await requisitar(caminho, opcoes, "application/json");
  if (resposta.status === 204) return undefined as T;
  return (await resposta.json()) as T;
}

/** Nome do arquivo do cabeçalho Content-Disposition (filename* tem prioridade). */
export function nomeDoAnexo(disposicao: string | null, padrao: string): string {
  if (!disposicao) return padrao;
  const estendido = /filename\*\s*=\s*UTF-8''([^;]+)/i.exec(disposicao)?.[1];
  if (estendido) {
    try {
      return decodeURIComponent(estendido.trim());
    } catch {
      /* codificação inválida: tenta o filename simples */
    }
  }
  const simples = /filename\s*=\s*"?([^";]+)"?/i.exec(disposicao)?.[1];
  return simples ? simples.trim() : padrao;
}

/**
 * Baixa um documento gerado pela API (PDF, Excel, CSV) com o token no cabeçalho, sem
 * expô-lo na URL. O arquivo vai direto para os downloads do navegador; nada fica salvo
 * no armazenamento da página. Devolve o nome do arquivo baixado.
 */
export async function baixar(caminho: string, opcoes: Opcoes = {}, nomePadrao = "documento"): Promise<string> {
  const resposta = await requisitar(caminho, opcoes, "*/*");
  const nome = nomeDoAnexo(resposta.headers.get("Content-Disposition"), nomePadrao);
  const url = URL.createObjectURL(await resposta.blob());
  try {
    const link = document.createElement("a");
    link.href = url;
    link.download = nome;
    link.rel = "noopener";
    document.body.appendChild(link);
    link.click();
    link.remove();
  } finally {
    // Dá tempo ao navegador de iniciar o download antes de liberar a memória.
    window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
  }
  return nome;
}

export function mensagemDeErro(erro: unknown): string {
  if (erro instanceof ErroApi) return erro.message;
  if (erro instanceof Error) return erro.message;
  return "Ocorreu um erro inesperado.";
}
