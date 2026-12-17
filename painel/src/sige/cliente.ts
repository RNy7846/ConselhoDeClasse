// Cliente do intermediário (Cloudflare Worker) que fala com o SIGE.
// - A sessão do SIGE (cookies) fica só neste objeto, em memória: nada vai para o
//   localStorage, sessionStorage ou disco. `encerrar()` a descarta.
// - Respeito ao servidor do SIGE: pausa mínima entre requisições, novas tentativas com espera
//   crescente só para leituras (GET) e tempo limite por requisição.
// - Envio de formulário (POST) nunca é repetido automaticamente: repetir um login errado
//   poderia bloquear a conta.

import { validarIntermediario } from "../lib/seguranca";

export type CodigoErroSige =
  | "configuracao"
  | "limite"
  | "rede"
  | "intermediario"
  | "bloqueado"
  | "credenciais"
  | "captcha"
  | "sessao_expirada"
  | "pagina_inesperada"
  | "cancelado";

export class ErroSige extends Error {
  override name = "ErroSige";
  constructor(
    readonly codigo: CodigoErroSige,
    mensagem: string,
  ) {
    super(mensagem);
  }
}

export interface PaginaSige {
  status: number; // status HTTP devolvido pelo SIGE
  url: string; // caminho final no SIGE (após redirecionamentos)
  html: string;
  scripts?: ScriptSige[]; // arquivos .js da página, lidos só para o mapa
  bytes?: Uint8Array; // resposta original, quando o pedido é binário (relatórios em planilha)
}

/** Arquivo .js do próprio SIGE (código estático, sem dados de estudantes). */
export interface ScriptSige {
  url: string;
  codigo: string;
}

export interface PedidoSige {
  metodo: "GET" | "POST";
  caminho: string; // sempre relativo ao SIGE: "/login.asp"
  campos?: [string, string][];
  referencia?: string;
  repetir?: boolean; // padrão: só GET
  binario?: boolean; // guarda também os bytes da resposta (planilhas e outros arquivos)
}

export interface OpcoesCliente {
  pausaMs?: number;
  tentativas?: number;
  tempoLimiteMs?: number;
  fetch?: typeof fetch;
  esperar?: (ms: number) => Promise<void>;
  agora?: () => number;
  sinal?: AbortSignal;
}

const esperarPadrao = (ms: number) => new Promise<void>((ok) => setTimeout(ok, ms));
const REPETIVEIS = new Set([429, 502, 503, 504]);
const NAO_REPETIR = new Set<CodigoErroSige>(["cancelado", "configuracao", "intermediario", "limite"]);
const LIMITE_SESSAO = 8 * 1024;

/** Decodifica o corpo conforme o charset (o SIGE é ISO-8859-1; windows-1252 é o superconjunto que os navegadores usam). */
export function decodificar(bytes: ArrayBuffer, tipo: string | null): string {
  const charset = /charset\s*=\s*"?([\w-]+)/i.exec(tipo ?? "")?.[1]?.toLowerCase();
  const rotulo = !charset || charset === "iso-8859-1" || charset === "latin1" ? "windows-1252" : charset;
  try {
    return new TextDecoder(rotulo).decode(bytes);
  } catch {
    return new TextDecoder("windows-1252").decode(bytes);
  }
}

export class ClienteSige {
  readonly #base: string;
  readonly #pausaMs: number;
  readonly #tentativas: number;
  readonly #tempoLimiteMs: number;
  readonly #fetch: typeof fetch;
  readonly #esperar: (ms: number) => Promise<void>;
  readonly #agora: () => number;
  readonly #sinal: AbortSignal | undefined;
  #sessao = "";
  #ultimaRequisicao = -Infinity;
  #fila: Promise<unknown> = Promise.resolve();

  constructor(urlIntermediario: string, opcoes: OpcoesCliente = {}) {
    try {
      this.#base = validarIntermediario(urlIntermediario);
    } catch (e) {
      const motivo = e instanceof Error ? e.message : "";
      throw new ErroSige("configuracao", `O endereço do intermediário não está configurado corretamente: ${motivo}`);
    }
    this.#pausaMs = opcoes.pausaMs ?? 1200;
    this.#tentativas = Math.max(1, opcoes.tentativas ?? 3);
    this.#tempoLimiteMs = opcoes.tempoLimiteMs ?? 30_000;
    this.#fetch = opcoes.fetch ?? ((...args) => fetch(...args));
    this.#esperar = opcoes.esperar ?? esperarPadrao;
    this.#agora = opcoes.agora ?? (() => Date.now());
    this.#sinal = opcoes.sinal;
  }

  get temSessao(): boolean {
    return this.#sessao !== "";
  }

  /** Descarta a sessão do SIGE (cookies) da memória. */
  encerrar(): void {
    this.#sessao = "";
  }

  /** Uma requisição por vez, na ordem (bloqueio de concorrência). */
  pedir(pedido: PedidoSige): Promise<PaginaSige> {
    const execucao = this.#fila.then(() => this.#executar(pedido));
    this.#fila = execucao.catch(() => undefined);
    return execucao;
  }

  async #executar(pedido: PedidoSige): Promise<PaginaSige> {
    const repetir = pedido.repetir ?? pedido.metodo === "GET";
    const tentativas = repetir ? this.#tentativas : 1;
    let ultimoErro: ErroSige | null = null;
    for (let tentativa = 1; tentativa <= tentativas; tentativa++) {
      if (tentativa > 1) await this.#esperar(1000 * 2 ** (tentativa - 2)); // 1 s, 2 s, 4 s…
      try {
        const pagina = await this.#uma(pedido);
        if (repetir && REPETIVEIS.has(pagina.status) && tentativa < tentativas) {
          ultimoErro = new ErroSige("rede", `O SIGE está sobrecarregado (HTTP ${pagina.status}).`);
          continue;
        }
        return pagina;
      } catch (e) {
        if (!(e instanceof ErroSige) || NAO_REPETIR.has(e.codigo)) throw e;
        ultimoErro = e;
      }
    }
    throw ultimoErro ?? new ErroSige("rede", "Não foi possível falar com o SIGE.");
  }

  async #uma(pedido: PedidoSige): Promise<PaginaSige> {
    if (this.#sinal?.aborted) throw new ErroSige("cancelado", "Operação cancelada.");
    const espera = this.#ultimaRequisicao + this.#pausaMs - this.#agora();
    if (espera > 0) await this.#esperar(espera);
    this.#ultimaRequisicao = this.#agora();

    const sinais = [AbortSignal.timeout(this.#tempoLimiteMs), ...(this.#sinal ? [this.#sinal] : [])];
    let resposta: Response;
    try {
      resposta = await this.#fetch(`${this.#base}/sige`, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...(this.#sessao ? { "X-Sige-Sessao": this.#sessao } : {}) },
        body: JSON.stringify({
          metodo: pedido.metodo,
          caminho: pedido.caminho,
          campos: pedido.campos ?? [],
          referencia: pedido.referencia ?? null,
        }),
        mode: "cors",
        credentials: "omit",
        cache: "no-store",
        redirect: "error", // o intermediário nunca redireciona: se isso acontecer, algo está errado
        referrerPolicy: "no-referrer",
        signal: AbortSignal.any(sinais),
      });
    } catch (e) {
      if (this.#sinal?.aborted) throw new ErroSige("cancelado", "Operação cancelada.");
      if (e instanceof DOMException && e.name === "TimeoutError") throw new ErroSige("rede", "O SIGE demorou demais para responder.");
      throw new ErroSige("rede", "Sem conexão com o intermediário. Verifique a internet e tente de novo.");
    }

    if (!resposta.ok) {
      let mensagem = `O intermediário respondeu com erro (HTTP ${resposta.status}).`;
      let codigo = "";
      try {
        const corpo = (await resposta.json()) as { erro?: unknown; mensagem?: unknown };
        if (typeof corpo.mensagem === "string" && corpo.mensagem.length <= 300) mensagem = corpo.mensagem;
        if (typeof corpo.erro === "string") codigo = corpo.erro;
      } catch {
        // corpo não é JSON: mantém a mensagem genérica
      }
      if (resposta.status === 429) throw new ErroSige("limite", mensagem);
      if (resposta.status === 403 && (codigo === "" || codigo === "origem_nao_permitida")) {
        throw new ErroSige("intermediario", "Este site não está autorizado no intermediário (confira ORIGENS_PERMITIDAS na Cloudflare).");
      }
      throw new ErroSige(resposta.status === 502 || resposta.status === 504 ? "rede" : "intermediario", mensagem);
    }

    const sessao = resposta.headers.get("X-Sige-Sessao");
    if (sessao !== null && sessao.length <= LIMITE_SESSAO) this.#sessao = sessao;
    const corpo = await resposta.arrayBuffer();
    const html = decodificar(corpo, resposta.headers.get("Content-Type"));
    // Só caminhos do próprio SIGE ("/…"), nunca endereços de outro site.
    const urlFinal = resposta.headers.get("X-Sige-Url");
    return {
      status: Number(resposta.headers.get("X-Sige-Status") ?? 0),
      url: urlFinal?.startsWith("/") && !urlFinal.startsWith("//") ? urlFinal : pedido.caminho,
      html,
      ...(pedido.binario ? { bytes: new Uint8Array(corpo) } : {}),
    };
  }
}
