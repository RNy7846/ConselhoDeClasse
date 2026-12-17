// @ts-check
/**
 * Intermediário do Painel Pedagógico ↔ SIGE Escola (Cloudflare Worker).
 *
 * Por que existe: o navegador proíbe uma página do github.io de fazer login e ler as
 * respostas de outro site (o SIGE não libera CORS). Este Worker repassa as requisições do
 * painel ao SIGE, e SOMENTE ao SIGE.
 *
 * O que ele NÃO faz (de propósito):
 * - não grava nada (sem KV, sem banco, sem arquivos) e não escreve logs;
 * - não guarda a sessão: os cookies do SIGE vão e voltam num cabeçalho (X-Sige-Sessao) e
 *   ficam apenas na memória da aba do navegador;
 * - não aceita outro destino além do SIGE, nem chamadas de sites não autorizados.
 *
 * Defesas (explicadas em SEGURANCA.md):
 * - quem chama: só os sites de ORIGENS_PERMITIDAS, e o corpo precisa ser JSON (o navegador
 *   faz a checagem prévia de CORS antes de enviar qualquer coisa);
 * - para onde: só o SIGE, só páginas (.asp, .aspx, .htm, .html ou pastas), sem "..", "%",
 *   "~" ou barra invertida no caminho; formulário (POST) só o de login; páginas com cara de
 *   ação ("excluir", "gravar"…) nunca;
 * - abuso: limite de pedidos e de tentativas de login por IP, e de logins no total, para que
 *   ninguém use o intermediário para adivinhar senhas (o SIGE veria o IP da Cloudflare e
 *   poderia bloquear todo mundo);
 * - tamanho e tempo: pedido até 32 KB, resposta até 5 MB (lida aos poucos), 25 s por pedido;
 * - resposta: text/plain, sem cache, proibida em molduras, em sandbox e com nosniff.
 *
 * Protocolo (usado por painel/src/sige/cliente.ts):
 *   POST /sige   {"metodo":"GET"|"POST","caminho":"/login.asp","campos":[["nome","valor"]],
 *                 "referencia":"/main.html"}
 *                cabeçalho opcional X-Sige-Sessao: "cookie1=a; cookie2=b"
 *   → corpo = bytes da página do SIGE (ISO-8859-1), cabeçalhos X-Sige-Status, X-Sige-Url,
 *     X-Sige-Sessao.
 *   GET /saude  → {"ok":true,"destino":"sige.seduc.ce.gov.br"}
 *
 * Variáveis (painel da Cloudflare → Settings → Variables, ou wrangler.toml):
 *   ORIGENS_PERMITIDAS  ex.: "https://usuario.github.io" (obrigatória; só https ou localhost)
 *   SIGE_BASE           padrão "https://sige.seduc.ce.gov.br" (só endereços *.seduc.ce.gov.br)
 * Limites da Cloudflare (opcionais, em wrangler.toml): LIMITE_PEDIDOS, LIMITE_LOGIN,
 * LIMITE_LOGIN_TOTAL. Sem eles valem os limites em memória de LIMITES.
 */

const SIGE_BASE_PADRAO = "https://sige.seduc.ce.gov.br";
const DOMINIO_SIGE = "seduc.ce.gov.br";
const LIMITE_CORPO_PEDIDO = 32 * 1024;
const LIMITE_SESSAO = 8 * 1024;
const LIMITE_RESPOSTA = 5 * 1024 * 1024;
const MAX_CAMPOS = 50;
const MAX_TAMANHO_VALOR = 1000;
const MAX_COOKIES = 30;
const MAX_TAMANHO_COOKIE = 4096;
const MAX_REDIRECIONAMENTOS = 5;
const TEMPO_LIMITE_MS = 25_000;
const UA_PADRAO =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36";
const CABECALHOS_EXPOSTOS = "X-Sige-Status, X-Sige-Url, X-Sige-Sessao";
const ORIGENS_LOCAIS = new Set(["localhost", "127.0.0.1", "[::1]"]);

/** Limites em memória (por instância do Worker). Na Cloudflare, os de wrangler.toml valem por região. */
export const LIMITES = Object.freeze({
  pedidosPorMinuto: 60, // por IP; o painel faz no máximo ~50 por minuto (pausa de 1,2 s)
  loginsPorMinuto: 5, // por IP
  loginsPor15Minutos: 10, // por IP
  loginsTotaisPorMinuto: 30, // todos os IPs juntos
});

/** Únicos caminhos que aceitam formulário (POST): abrir a tela de login e enviar usuário e senha. */
const CAMINHOS_POST = new Set(["/login.asp"]);
/** Páginas que alteram ou apagam dados nunca são abertas, nem por GET. */
const ACOES_PROIBIDAS = /(excluir|exclusao|apagar|delet|remover|remocao|gravar|salvar)/i;
/**
 * Pastas e um arquivo opcional: página (.asp, .aspx, .htm, .html) ou script (.js, que o painel lê para
 * achar os endereços usados pelas listas de escolha). Consulta só com caracteres que o parser de URL
 * não reescreve.
 */
const CAMINHO_VALIDO =
  /^\/(?:[A-Za-z0-9_-]+\/)*(?:[A-Za-z0-9_-]+(?:\.(?:asp|aspx|htm|html)|(?:\.[A-Za-z0-9_-]+)*\.js)?)?(?:\?[A-Za-z0-9_.~%=&+,;:/*!()@$-]*)?$/i;
const NOME_CAMPO = /^[A-Za-z0-9_.[\]-]{1,100}$/;
const CONTROLE = /[\u0000-\u001f\u007f]/;
const CAMPO_SENHA = /senha|password|passwd|pwd/i;
const NOME_COOKIE = /^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/;
const VALOR_COOKIE = /^(?:"[\x21\x23-\x2B\x2D-\x3A\x3C-\x5B\x5D-\x7E]*"|[\x21\x23-\x2B\x2D-\x3A\x3C-\x5B\x5D-\x7E]*)$/;

/** Cabeçalhos de proteção em TODAS as respostas (inclusive erros e preflight). */
const SEGURANCA = Object.freeze({
  "Cache-Control": "no-store",
  "Content-Security-Policy": "default-src 'none'; frame-ancestors 'none'; sandbox",
  "Cross-Origin-Resource-Policy": "same-origin",
  "Referrer-Policy": "no-referrer",
  "Strict-Transport-Security": "max-age=31536000",
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
});

/**
 * @typedef {{ limit(opcoes: { key: string }): Promise<{ success: boolean }> }} LimiteCloudflare
 * @typedef {{
 *   ORIGENS_PERMITIDAS?: string,
 *   SIGE_BASE?: string,
 *   LIMITE_PEDIDOS?: LimiteCloudflare,
 *   LIMITE_LOGIN?: LimiteCloudflare,
 *   LIMITE_LOGIN_TOTAL?: LimiteCloudflare,
 * }} Ambiente
 * @typedef {{ metodo: "GET" | "POST", caminho: string, campos: [string, string][], referencia: string | null, tentativaLogin: boolean }} Pedido
 * @typedef {{ pedidos: Limitador, loginsMinuto: Limitador, logins15: Limitador, loginsTotal: Limitador }} Memoria
 */

/** Erro de pedido com status HTTP e código próprios (a mensagem vai para o painel). */
export class ErroPedido extends Error {
  /**
   * @param {number} status
   * @param {string} codigo
   * @param {string} mensagem
   */
  constructor(status, codigo, mensagem) {
    super(mensagem);
    this.status = status;
    this.codigo = codigo;
  }
}

class ErroTamanho extends Error {}

/**
 * Cria o intermediário com limites próprios em memória (cada instância conta do zero).
 * @param {() => number} [relogio]
 */
export function criarIntermediario(relogio = () => Date.now()) {
  /** @type {Memoria} */
  const memoria = {
    pedidos: new Limitador(LIMITES.pedidosPorMinuto, 60_000),
    loginsMinuto: new Limitador(LIMITES.loginsPorMinuto, 60_000),
    logins15: new Limitador(LIMITES.loginsPor15Minutos, 15 * 60_000),
    loginsTotal: new Limitador(LIMITES.loginsTotaisPorMinuto, 60_000),
  };
  return {
    /**
     * @param {Request} request
     * @param {Ambiente} env
     * @returns {Promise<Response>}
     */
    async fetch(request, env) {
      try {
        return await atender(request, env, memoria, relogio);
      } catch {
        // Nunca devolve detalhes internos (e nada é registrado: o pedido pode ter a senha).
        return erro(500, "interno", "Falha no intermediário.");
      }
    },
  };
}

/**
 * @param {Request} request
 * @param {Ambiente} env
 * @param {Memoria} memoria
 * @param {() => number} relogio
 * @returns {Promise<Response>}
 */
async function atender(request, env, memoria, relogio) {
  const url = new URL(request.url);
  const origem = request.headers.get("Origin");
  const permitida = origemPermitida(origem, env);
  const cors = permitida && origem ? cabecalhosCors(origem) : {};

  if (request.method === "OPTIONS") {
    if (!permitida) return erro(403, "origem_nao_permitida", "Site não autorizado a usar este intermediário.");
    /** @type {Record<string, string>} */
    const preflight = {
      ...SEGURANCA,
      ...cors,
      "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type, X-Sige-Sessao",
      "Access-Control-Max-Age": "600",
    };
    // Chrome/Edge pedem esta confirmação quando um site publicado conversa com um
    // intermediário rodando no próprio computador (servidor-local.mjs).
    if (request.headers.get("Access-Control-Request-Private-Network") === "true") {
      preflight["Access-Control-Allow-Private-Network"] = "true";
    }
    return new Response(null, { status: 204, headers: preflight });
  }

  if (url.pathname === "/saude") {
    if (request.method !== "GET") return erro(405, "metodo_invalido", "Use GET.", cors);
    return json(200, { ok: true, destino: baseSige(env).host }, cors);
  }
  if (url.pathname !== "/sige") return erro(404, "nao_encontrado", "Rota inexistente.", cors);
  if (request.method !== "POST") return erro(405, "metodo_invalido", "Use POST.", cors);
  if (!permitida) return erro(403, "origem_nao_permitida", "Site não autorizado a usar este intermediário.");
  // JSON obriga o navegador a fazer a checagem prévia (CORS) antes de enviar o pedido.
  if (!/^application\/json\s*(;|$)/i.test(request.headers.get("Content-Type") ?? "")) {
    return erro(415, "tipo_invalido", "O pedido precisa ser enviado em JSON.", cors);
  }

  // A Cloudflare preenche CF-Connecting-IP (o usuário não consegue falsificá-lo); o servidor
  // local o substitui pelo endereço da conexão.
  const ip = request.headers.get("CF-Connecting-IP") || "desconhecido";
  if (!(await permitir(env.LIMITE_PEDIDOS, memoria.pedidos, `p:${ip}`, relogio()))) {
    return limiteExcedido(cors, "Muitos pedidos seguidos ao intermediário. Espere um minuto e tente de novo.");
  }

  const sessao = request.headers.get("X-Sige-Sessao") ?? "";
  if (sessao.length > LIMITE_SESSAO) return erro(400, "sessao_invalida", "Sessão do SIGE grande demais.", cors);

  /** @type {Pedido} */
  let pedido;
  try {
    pedido = await lerPedido(request);
  } catch (e) {
    if (e instanceof ErroPedido) return erro(e.status, e.codigo, e.message, cors);
    return erro(400, "pedido_invalido", "Pedido inválido.", cors);
  }

  if (pedido.tentativaLogin) {
    const agora = relogio();
    const liberado =
      (await permitir(env.LIMITE_LOGIN, memoria.loginsMinuto, `l:${ip}`, agora)) &&
      memoria.logins15.consumir(`l:${ip}`, agora) === 0 &&
      (await permitir(env.LIMITE_LOGIN_TOTAL, memoria.loginsTotal, "todos", agora));
    if (!liberado) {
      return limiteExcedido(
        cors,
        "Muitas tentativas de login seguidas. Por segurança (e para não bloquear a sua conta no SIGE), espere alguns minutos e tente de novo.",
      );
    }
  }

  const base = baseSige(env);
  const destino = new URL(pedido.caminho, base);
  if (destino.origin !== base.origin || destino.pathname + destino.search !== pedido.caminho) {
    return erro(400, "destino_invalido", "Só é permitido acessar o SIGE.", cors);
  }

  const pote = lerCookies(sessao);
  /** @type {{ resposta: Response, url: URL }} */
  let resposta;
  /** @type {Uint8Array<ArrayBuffer>} */
  let corpo;
  try {
    resposta = await seguir(destino, pedido, pote, base, agenteSeguro(request.headers.get("User-Agent")));
    corpo = await lerLimitado(resposta.resposta.body, LIMITE_RESPOSTA, resposta.resposta.headers.get("Content-Length"));
  } catch (e) {
    if (e instanceof ErroTamanho) return erro(502, "resposta_grande", "A página do SIGE é grande demais para o intermediário.", cors);
    const tempo = e instanceof Error && (e.name === "TimeoutError" || e.name === "AbortError");
    return tempo
      ? erro(504, "tempo_esgotado", "O SIGE não respondeu a tempo.", cors)
      : erro(502, "falha_sige", "Não foi possível falar com o SIGE.", cors);
  }

  return new Response(corpo, {
    status: 200,
    headers: {
      ...SEGURANCA,
      ...cors,
      // text/plain: mesmo que alguém abra esta resposta direto no navegador, o HTML do SIGE
      // não é interpretado. O painel decodifica pelo charset.
      "Content-Type": `text/plain; charset=${charsetDe(resposta.resposta.headers.get("Content-Type"))}`,
      "X-Sige-Status": String(resposta.resposta.status),
      "X-Sige-Url": resposta.url.pathname + resposta.url.search,
      "X-Sige-Sessao": escreverCookies(pote),
    },
  });
}

// ------------------------------------------------------------------ origem e CORS
/**
 * Origens válidas de ORIGENS_PERMITIDAS: só https (ou http em localhost), sem caminho.
 * "*", "null" e endereços malformados são ignorados.
 * @param {Ambiente} env
 */
export function listaOrigens(env) {
  return (env.ORIGENS_PERMITIDAS ?? "")
    .split(",")
    .map((o) => o.trim().replace(/\/+$/, ""))
    .filter((o) => {
      try {
        const u = new URL(o);
        if (u.origin !== o || u.username || u.password) return false;
        return u.protocol === "https:" || (u.protocol === "http:" && ORIGENS_LOCAIS.has(u.hostname));
      } catch {
        return false;
      }
    });
}

/**
 * @param {string | null} origem
 * @param {Ambiente} env
 */
export function origemPermitida(origem, env) {
  if (!origem) return false;
  return listaOrigens(env).includes(origem);
}

/** @param {string} origem */
function cabecalhosCors(origem) {
  return {
    "Access-Control-Allow-Origin": origem,
    "Access-Control-Expose-Headers": CABECALHOS_EXPOSTOS,
    Vary: "Origin",
  };
}

/**
 * Endereço do SIGE: https e dentro de seduc.ce.gov.br (uma configuração errada não vira um
 * repassador para qualquer site).
 * @param {Ambiente} env
 */
export function baseSige(env) {
  const base = new URL(env.SIGE_BASE || SIGE_BASE_PADRAO);
  const dominioOk = base.hostname === DOMINIO_SIGE || base.hostname.endsWith(`.${DOMINIO_SIGE}`);
  if (base.protocol !== "https:" || !dominioOk || base.username || base.password) {
    throw new Error("SIGE_BASE precisa ser um endereço https do SIGE.");
  }
  return new URL(base.origin);
}

// ------------------------------------------------------------------ limites de uso
/**
 * Janela deslizante em memória: no máximo `limite` usos por chave dentro de `janelaMs`.
 * Guarda no máximo `maxChaves` chaves (descarta as mais antigas).
 */
export class Limitador {
  /**
   * @param {number} limite
   * @param {number} janelaMs
   * @param {number} [maxChaves]
   */
  constructor(limite, janelaMs, maxChaves = 10_000) {
    this.limite = limite;
    this.janelaMs = janelaMs;
    this.maxChaves = maxChaves;
    /** @type {Map<string, number[]>} */
    this.usos = new Map();
  }

  /**
   * Registra um uso. Devolve 0 se liberado ou os segundos até liberar.
   * @param {string} chave
   * @param {number} agora
   */
  consumir(chave, agora) {
    const recentes = (this.usos.get(chave) ?? []).filter((t) => t > agora - this.janelaMs);
    this.usos.delete(chave);
    if (recentes.length >= this.limite) {
      this.usos.set(chave, recentes);
      return Math.max(1, Math.ceil(((recentes[0] ?? agora) + this.janelaMs - agora) / 1000));
    }
    recentes.push(agora);
    this.usos.set(chave, recentes);
    if (this.usos.size > this.maxChaves) {
      const maisAntiga = this.usos.keys().next().value;
      if (maisAntiga !== undefined) this.usos.delete(maisAntiga);
    }
    return 0;
  }
}

/**
 * Usa o limite da Cloudflare quando configurado; senão (ou se ele falhar), o da memória.
 * @param {LimiteCloudflare | undefined} limite
 * @param {Limitador} memoria
 * @param {string} chave
 * @param {number} agora
 */
async function permitir(limite, memoria, chave, agora) {
  if (limite) {
    try {
      return (await limite.limit({ key: chave })).success;
    } catch {
      // segue para o limite em memória
    }
  }
  return memoria.consumir(chave, agora) === 0;
}

/**
 * @param {Record<string, string>} cors
 * @param {string} mensagem
 */
function limiteExcedido(cors, mensagem) {
  return erro(429, "limite", mensagem, { ...cors, "Retry-After": "60" });
}

// ------------------------------------------------------------------ pedido
/**
 * Lê um corpo em partes, parando assim que passar do limite (nunca carrega tudo antes de medir).
 * @param {ReadableStream<Uint8Array> | null} corpo
 * @param {number} limite
 * @param {string | null} [declarado] Content-Length informado
 * @returns {Promise<Uint8Array<ArrayBuffer>>}
 */
export async function lerLimitado(corpo, limite, declarado = null) {
  if (declarado !== null && Number(declarado) > limite) {
    await corpo?.cancel();
    throw new ErroTamanho();
  }
  if (!corpo) return new Uint8Array(0);
  const leitor = corpo.getReader();
  /** @type {Uint8Array[]} */
  const partes = [];
  let total = 0;
  for (;;) {
    const { done, value } = await leitor.read();
    if (done) break;
    total += value.byteLength;
    if (total > limite) {
      await leitor.cancel();
      throw new ErroTamanho();
    }
    partes.push(value);
  }
  const tudo = new Uint8Array(total);
  let posicao = 0;
  for (const parte of partes) {
    tudo.set(parte, posicao);
    posicao += parte.byteLength;
  }
  return tudo;
}

/**
 * Valida o corpo JSON enviado pelo painel.
 * @param {Request} request
 * @returns {Promise<Pedido>}
 */
export async function lerPedido(request) {
  /** @type {string} */
  let texto;
  try {
    const bytes = await lerLimitado(request.body, LIMITE_CORPO_PEDIDO, request.headers.get("Content-Length"));
    texto = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch (e) {
    if (e instanceof ErroTamanho) throw new ErroPedido(413, "pedido_grande", "Pedido grande demais.");
    throw new ErroPedido(400, "pedido_invalido", "Pedido ilegível.");
  }
  /** @type {unknown} */
  let dados;
  try {
    dados = JSON.parse(texto);
  } catch {
    throw invalido("Pedido não é um JSON válido.");
  }
  if (!dados || typeof dados !== "object" || Array.isArray(dados)) throw invalido("Pedido inválido.");
  const d = /** @type {Record<string, unknown>} */ (dados);

  const metodo = d.metodo === "POST" ? "POST" : d.metodo === "GET" ? "GET" : null;
  if (!metodo) throw invalido("metodo deve ser GET ou POST.");
  const caminho = caminhoSeguro(d.caminho);
  if (!caminho) throw invalido("caminho inválido.");
  const pasta = caminho.split("?", 1)[0]?.toLowerCase() ?? "";
  if (ACOES_PROIBIDAS.test(caminho)) {
    throw new ErroPedido(403, "acao_proibida", "O painel só lê o SIGE: páginas que alteram ou apagam dados são bloqueadas.");
  }
  if (metodo === "POST" && !CAMINHOS_POST.has(pasta)) {
    throw new ErroPedido(403, "post_proibido", "O intermediário só envia o formulário de login do SIGE.");
  }
  // Referência inválida não derruba o pedido: só deixa de ser enviada.
  const referencia = caminhoSeguro(d.referencia);

  /** @type {[string, string][]} */
  const campos = [];
  if (d.campos != null) {
    if (!Array.isArray(d.campos) || d.campos.length > MAX_CAMPOS) throw invalido("campos inválidos.");
    for (const par of d.campos) {
      if (
        !Array.isArray(par) ||
        par.length !== 2 ||
        typeof par[0] !== "string" ||
        typeof par[1] !== "string" ||
        !NOME_CAMPO.test(par[0]) ||
        par[1].length > MAX_TAMANHO_VALOR ||
        CONTROLE.test(par[1])
      ) {
        throw invalido("campos inválidos.");
      }
      campos.push([par[0], par[1]]);
    }
  }
  if (metodo === "GET" && campos.length) throw invalido("GET não leva campos.");
  const tentativaLogin = metodo === "POST" && campos.some(([nome, valor]) => CAMPO_SENHA.test(nome) && valor !== "");
  return { metodo, caminho, campos, referencia, tentativaLogin };
}

/** @param {string} mensagem */
function invalido(mensagem) {
  return new ErroPedido(400, "pedido_invalido", mensagem);
}

/**
 * Caminho relativo ao SIGE no formato de CAMINHO_VALIDO (ou null).
 * @param {unknown} valor
 */
export function caminhoSeguro(valor) {
  if (typeof valor !== "string" || valor.length > 500 || !CAMINHO_VALIDO.test(valor)) return null;
  return valor;
}

/**
 * User-Agent do navegador do usuário (o SIGE trata melhor um navegador comum), se for texto simples.
 * @param {string | null} agente
 */
function agenteSeguro(agente) {
  return agente && agente.length <= 300 && /^[\x20-\x7e]+$/.test(agente) ? agente : UA_PADRAO;
}

/** @param {string | null} tipo */
function charsetDe(tipo) {
  return /charset\s*=\s*"?([A-Za-z0-9_-]{1,40})/i.exec(tipo ?? "")?.[1]?.toLowerCase() ?? "iso-8859-1";
}

// ------------------------------------------------------------------ requisição ao SIGE
/**
 * Faz a requisição e segue redirecionamentos dentro do SIGE, guardando os cookies de cada passo.
 * @param {URL} destino
 * @param {Pedido} pedido
 * @param {Map<string, string>} pote
 * @param {URL} base
 * @param {string} agente
 * @returns {Promise<{ resposta: Response, url: URL }>}
 */
async function seguir(destino, pedido, pote, base, agente) {
  let url = destino;
  let metodo = pedido.metodo;
  /** @type {string | undefined} */
  let corpo = metodo === "POST" ? codificarFormulario(pedido.campos) : undefined;
  let referencia = new URL(pedido.referencia ?? "/", base).toString();
  const sinal = AbortSignal.timeout(TEMPO_LIMITE_MS);

  for (let salto = 0; ; salto++) {
    /** @type {Record<string, string>} */
    const cabecalhos = {
      "User-Agent": agente,
      Accept: "text/html,application/xhtml+xml,*/*;q=0.8",
      "Accept-Language": "pt-BR,pt;q=0.9",
      Referer: referencia,
    };
    const cookies = escreverCookies(pote);
    if (cookies) cabecalhos.Cookie = cookies;
    if (corpo !== undefined) {
      cabecalhos["Content-Type"] = "application/x-www-form-urlencoded";
      cabecalhos.Origin = base.origin;
    }

    const resposta = await fetch(url, { method: metodo, headers: cabecalhos, body: corpo, redirect: "manual", signal: sinal });
    aplicarSetCookie(pote, resposta.headers);

    const local = resposta.headers.get("Location");
    if (resposta.status >= 300 && resposta.status < 400 && local && salto < MAX_REDIRECIONAMENTOS) {
      /** @type {URL | null} */
      let proximo = null;
      try {
        proximo = new URL(local, url);
      } catch {
        // Location malformado: devolve a resposta como está
      }
      if (!proximo || proximo.origin !== base.origin) return { resposta, url }; // nunca sai do SIGE
      await resposta.body?.cancel();
      referencia = url.toString();
      if (resposta.status !== 307 && resposta.status !== 308) {
        metodo = "GET";
        corpo = undefined;
      }
      url = proximo;
      continue;
    }
    return { resposta, url };
  }
}

/**
 * Codifica um formulário como o navegador faria numa página ISO-8859-1 (o SIGE é ASP clássico):
 * bytes Latin-1 em %XX; caracteres fora do Latin-1 viram referência numérica (&#NNNN;).
 * @param {[string, string][]} campos
 */
export function codificarFormulario(campos) {
  return campos.map(([nome, valor]) => `${codificarLatin1(nome)}=${codificarLatin1(valor)}`).join("&");
}

/** @param {string} texto */
export function codificarLatin1(texto) {
  let saida = "";
  for (const caractere of texto) {
    const codigo = /** @type {number} */ (caractere.codePointAt(0));
    if (/[A-Za-z0-9*\-._]/.test(caractere)) saida += caractere;
    else if (caractere === " ") saida += "+";
    else if (codigo < 256) saida += `%${codigo.toString(16).toUpperCase().padStart(2, "0")}`;
    else saida += codificarLatin1(`&#${codigo};`);
  }
  return saida;
}

// ------------------------------------------------------------------ cookies
/**
 * @param {string} nome
 * @param {string} valor
 */
function cookieValido(nome, valor) {
  return NOME_COOKIE.test(nome) && nome.length <= 200 && valor.length <= MAX_TAMANHO_COOKIE && VALOR_COOKIE.test(valor);
}

/**
 * Lê o cabeçalho X-Sige-Sessao. Pares fora do padrão de cookie são descartados.
 * @param {string} texto
 */
export function lerCookies(texto) {
  /** @type {Map<string, string>} */
  const pote = new Map();
  for (const parte of texto.split(";")) {
    const i = parte.indexOf("=");
    if (i <= 0) continue;
    const nome = parte.slice(0, i).trim();
    const valor = parte.slice(i + 1).trim();
    if (cookieValido(nome, valor) && pote.size < MAX_COOKIES) pote.set(nome, valor);
  }
  return pote;
}

/** @param {Map<string, string>} pote */
export function escreverCookies(pote) {
  return [...pote].map(([n, v]) => `${n}=${v}`).join("; ");
}

/**
 * Aplica os Set-Cookie da resposta: grava, atualiza ou remove (Max-Age=0 / Expires no passado).
 * @param {Map<string, string>} pote
 * @param {Headers} cabecalhos
 */
export function aplicarSetCookie(pote, cabecalhos) {
  for (const linha of cabecalhos.getSetCookie()) {
    const [par = "", ...atributos] = linha.split(";");
    const i = par.indexOf("=");
    if (i <= 0) continue;
    const nome = par.slice(0, i).trim();
    const valor = par.slice(i + 1).trim();
    if (!NOME_COOKIE.test(nome)) continue;
    const expirado = atributos.some((a) => {
      const [chave = "", v = ""] = a.split("=").map((s) => s.trim());
      if (/^max-age$/i.test(chave)) return Number(v) <= 0;
      if (/^expires$/i.test(chave)) return Date.parse(v) < Date.now();
      return false;
    });
    if (expirado || valor === "") pote.delete(nome);
    else if (cookieValido(nome, valor) && (pote.has(nome) || pote.size < MAX_COOKIES)) pote.set(nome, valor);
  }
}

// ------------------------------------------------------------------ respostas
/**
 * @param {number} status
 * @param {unknown} dados
 * @param {Record<string, string>} [extra]
 */
function json(status, dados, extra = {}) {
  return new Response(JSON.stringify(dados), {
    status,
    headers: { ...SEGURANCA, ...extra, "Content-Type": "application/json; charset=utf-8" },
  });
}

/**
 * @param {number} status
 * @param {string} codigo
 * @param {string} mensagem
 * @param {Record<string, string>} [extra]
 */
function erro(status, codigo, mensagem, extra = {}) {
  return json(status, { erro: codigo, mensagem }, extra);
}

// Instância usada pela Cloudflare (no fim do arquivo: depende das classes acima).
export default criarIntermediario();
