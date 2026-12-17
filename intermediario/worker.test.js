// @ts-check
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  LIMITES,
  Limitador,
  aplicarSetCookie,
  caminhoSeguro,
  codificarFormulario,
  criarIntermediario,
  lerCookies,
  listaOrigens,
  origemPermitida,
} from "./worker.js";

const ENV = { ORIGENS_PERMITIDAS: "https://escola.github.io, http://localhost:5173/" };
const SITE = "https://escola.github.io";
const LOGIN = {
  metodo: "POST",
  caminho: "/login.asp",
  campos: [
    ["nm_Login", "joao"],
    ["nm_Senha", "x"],
  ],
};

/** @type {ReturnType<typeof criarIntermediario>} */
let worker;
let agora = 1_000_000;
beforeEach(() => {
  agora = 1_000_000;
  worker = criarIntermediario(() => agora);
});
afterEach(() => {
  vi.unstubAllGlobals();
});

/**
 * @param {unknown} corpo
 * @param {Record<string, string>} [cabecalhos]
 */
function pedido(corpo, cabecalhos = {}) {
  return new Request("https://intermediario.exemplo/sige", {
    method: "POST",
    headers: { Origin: SITE, "Content-Type": "application/json", ...cabecalhos },
    body: typeof corpo === "string" ? corpo : JSON.stringify(corpo),
  });
}

/**
 * Resposta falsa do SIGE.
 * @param {number} status
 * @param {string} corpo
 * @param {[string, string][]} cabecalhos
 */
function respostaSige(status, corpo, cabecalhos = []) {
  const h = new Headers({ "Content-Type": "text/html; charset=iso-8859-1" });
  for (const [n, v] of cabecalhos) h.append(n, v);
  return new Response(status >= 300 && status < 400 ? null : corpo, { status, headers: h });
}

/** SIGE falso que sempre responde 200 e conta as chamadas. */
function sigeFalso() {
  const espiao = vi.fn(async () => respostaSige(200, "<html>ok</html>"));
  vi.stubGlobal("fetch", espiao);
  return espiao;
}

describe("origem", () => {
  it("aceita só as origens listadas (ignora barra final e espaços)", () => {
    expect(origemPermitida(SITE, ENV)).toBe(true);
    expect(origemPermitida("http://localhost:5173", ENV)).toBe(true);
    expect(origemPermitida("https://outro.github.io", ENV)).toBe(false);
    expect(origemPermitida(null, ENV)).toBe(false);
    expect(origemPermitida(SITE, {})).toBe(false); // sem configuração, ninguém usa
  });

  it("ignora configurações perigosas: curinga, null, caminho e http fora do localhost", () => {
    const env = { ORIGENS_PERMITIDAS: "*, null, https://escola.github.io/painel, http://escola.exemplo, https://user:x@a.exemplo, https://ok.exemplo" };
    expect(listaOrigens(env)).toEqual(["https://ok.exemplo"]);
    expect(origemPermitida("null", env)).toBe(false);
    expect(origemPermitida("http://escola.exemplo", env)).toBe(false);
  });

  it("responde ao preflight só para origem autorizada", async () => {
    const ok = await worker.fetch(new Request("https://x/sige", { method: "OPTIONS", headers: { Origin: SITE } }), ENV);
    expect(ok.status).toBe(204);
    expect(ok.headers.get("Access-Control-Allow-Origin")).toBe(SITE);
    expect(ok.headers.get("Access-Control-Allow-Headers")).toContain("X-Sige-Sessao");

    const negado = await worker.fetch(
      new Request("https://x/sige", { method: "OPTIONS", headers: { Origin: "https://malicioso.exemplo" } }),
      ENV,
    );
    expect(negado.status).toBe(403);
    expect(negado.headers.get("Access-Control-Allow-Origin")).toBeNull();
  });

  it("confirma acesso à rede local só quando o navegador pede e a origem é autorizada", async () => {
    const pedido = { Origin: SITE, "Access-Control-Request-Private-Network": "true" };
    const ok = await worker.fetch(new Request("http://localhost:8787/sige", { method: "OPTIONS", headers: pedido }), ENV);
    expect(ok.headers.get("Access-Control-Allow-Private-Network")).toBe("true");

    const semPedido = await worker.fetch(new Request("https://x/sige", { method: "OPTIONS", headers: { Origin: SITE } }), ENV);
    expect(semPedido.headers.get("Access-Control-Allow-Private-Network")).toBeNull();

    const estranho = await worker.fetch(
      new Request("http://localhost:8787/sige", { method: "OPTIONS", headers: { ...pedido, Origin: "https://malicioso.exemplo" } }),
      ENV,
    );
    expect(estranho.status).toBe(403);
    expect(estranho.headers.get("Access-Control-Allow-Private-Network")).toBeNull();
  });

  it("recusa POST de site não autorizado ou sem Origin sem chamar o SIGE", async () => {
    const espiao = sigeFalso();
    const r = await worker.fetch(pedido({ metodo: "GET", caminho: "/" }, { Origin: "https://malicioso.exemplo" }), ENV);
    expect(r.status).toBe(403);
    const semOrigem = new Request("https://x/sige", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" });
    expect((await worker.fetch(semOrigem, ENV)).status).toBe(403);
    expect(espiao).not.toHaveBeenCalled();
  });

  it("exige JSON (formulário comum de outro site não passa pela checagem prévia do navegador)", async () => {
    const espiao = sigeFalso();
    const r = await worker.fetch(pedido({ metodo: "GET", caminho: "/" }, { "Content-Type": "text/plain" }), ENV);
    expect(r.status).toBe(415);
    expect(espiao).not.toHaveBeenCalled();
  });
});

describe("cabeçalhos de proteção", () => {
  it("vão em todas as respostas: sucesso, erro, preflight e /saude", async () => {
    sigeFalso();
    const respostas = [
      await worker.fetch(pedido({ metodo: "GET", caminho: "/main.html" }), ENV),
      await worker.fetch(pedido("{"), ENV),
      await worker.fetch(pedido({ metodo: "GET", caminho: "/" }, { Origin: "https://malicioso.exemplo" }), ENV),
      await worker.fetch(new Request("https://x/sige", { method: "OPTIONS", headers: { Origin: SITE } }), ENV),
      await worker.fetch(new Request("https://x/saude"), ENV),
      await worker.fetch(new Request("https://x/outra"), ENV),
    ];
    for (const r of respostas) {
      expect(r.headers.get("X-Content-Type-Options")).toBe("nosniff");
      expect(r.headers.get("Cache-Control")).toBe("no-store");
      expect(r.headers.get("X-Frame-Options")).toBe("DENY");
      expect(r.headers.get("Content-Security-Policy")).toContain("frame-ancestors 'none'");
      expect(r.headers.get("Content-Security-Policy")).toContain("sandbox");
      expect(r.headers.get("Referrer-Policy")).toBe("no-referrer");
    }
  });

  it("devolve a página do SIGE como texto (o navegador nunca a interpreta como HTML)", async () => {
    sigeFalso();
    const r = await worker.fetch(pedido({ metodo: "GET", caminho: "/main.html" }), ENV);
    expect(r.headers.get("Content-Type")).toBe("text/plain; charset=iso-8859-1");
  });
});

describe("validação do pedido", () => {
  /** @type {[string, unknown][]} */
  const invalidos = [
    ["não é JSON", "{"],
    ["JSON que não é objeto", "[1]"],
    ["método estranho", { metodo: "DELETE", caminho: "/" }],
    ["caminho absoluto para outro site", { metodo: "GET", caminho: "https://malicioso.exemplo/" }],
    ["caminho que vira outro host", { metodo: "GET", caminho: "//malicioso.exemplo/x" }],
    ["barra invertida", { metodo: "GET", caminho: "/\\malicioso.exemplo" }],
    ["subir pastas com ..", { metodo: "GET", caminho: "/academico/../admin.asp" }],
    ["subir pastas disfarçado", { metodo: "GET", caminho: "/academico/%2e%2e/admin.asp" }],
    ["nome curto do IIS (~)", { metodo: "GET", caminho: "/LOGIN~1.ASP" }],
    ["arquivo que não é página", { metodo: "GET", caminho: "/web.config" }],
    ["aspas na consulta", { metodo: "GET", caminho: "/a.asp?x='1'" }],
    ["fragmento", { metodo: "GET", caminho: "/a.asp#x" }],
    ["campos num GET", { metodo: "GET", caminho: "/", campos: [["a", "b"]] }],
    ["campo malformado", { metodo: "POST", caminho: "/login.asp", campos: [["a"]] }],
    ["nome de campo estranho", { metodo: "POST", caminho: "/login.asp", campos: [["a b=c", "1"]] }],
    ["caractere de controle no valor", { metodo: "POST", caminho: "/login.asp", campos: [["a", "x\r\ny"]] }],
    ["valor grande demais", { metodo: "POST", caminho: "/login.asp", campos: [["a", "x".repeat(1001)]] }],
  ];
  it.each(invalidos)("recusa: %s", async (_nome, corpo) => {
    const espiao = sigeFalso();
    const r = await worker.fetch(pedido(corpo), ENV);
    expect(r.status).toBe(400);
    expect(r.headers.get("Access-Control-Allow-Origin")).toBe(SITE); // o painel consegue ler o erro
    expect(espiao).not.toHaveBeenCalled();
  });

  it("formulário (POST) só para o login", async () => {
    const espiao = sigeFalso();
    const r = await worker.fetch(pedido({ metodo: "POST", caminho: "/academico/notas.asp", campos: [["nota", "10"]] }), ENV);
    expect(r.status).toBe(403);
    expect(await r.json()).toMatchObject({ erro: "post_proibido" });
    // o IIS não diferencia maiúsculas: /LOGIN.ASP continua sendo o login
    expect((await worker.fetch(pedido({ ...LOGIN, caminho: "/LOGIN.ASP" }), ENV)).status).toBe(200);
    expect(espiao).toHaveBeenCalledTimes(1);
  });

  it.each(["/aluno/excluir.asp?id=1", "/x.asp?acao=gravar", "/Notas/SalvarNotas.asp", "/apagar.asp"])("nunca abre ações: %s", async (caminho) => {
    const espiao = sigeFalso();
    const r = await worker.fetch(pedido({ metodo: "GET", caminho }), ENV);
    expect(r.status).toBe(403);
    expect(await r.json()).toMatchObject({ erro: "acao_proibida" });
    expect(espiao).not.toHaveBeenCalled();
  });

  it("aceita os caminhos do SIGE", () => {
    for (const ok of ["/", "/main.html", "/login.asp", "/academico/", "/academico/inicio.asp?cd=12&ano=2026", "/a/b/c.aspx?x=%C3%A9+1"]) {
      expect(caminhoSeguro(ok)).toBe(ok);
    }
  });

  it("aceita scripts .js do SIGE, só pelos mesmos caminhos seguros", () => {
    for (const ok of ["/Academico/js/funcoes.js", "/js/util.ajax.js", "/Academico/Relatorios/MapaDeNotas/mapa_notas.asp?Inc_Alt=P"]) {
      expect(caminhoSeguro(ok)).toBe(ok);
    }
    for (const ruim of ["/js/..js", "/js/../x.js", "/js/.js", "/js/a..js", "/js/a.js/../b", "/x.json", "/x.css", "/x.exe"]) {
      expect(caminhoSeguro(ruim)).toBeNull();
    }
  });

  it("script .js também passa pelos bloqueios de POST e de ações", async () => {
    const espiao = sigeFalso();
    expect((await worker.fetch(pedido({ metodo: "POST", caminho: "/js/funcoes.js" }), ENV)).status).toBe(403);
    expect((await worker.fetch(pedido({ metodo: "GET", caminho: "/js/salvarNotas.js" }), ENV)).status).toBe(403);
    expect(espiao).not.toHaveBeenCalled();
    expect((await worker.fetch(pedido({ metodo: "GET", caminho: "/Academico/js/funcoes.js" }), ENV)).status).toBe(200);
    expect(espiao).toHaveBeenCalledTimes(1);
  });

  it("referência inválida é só descartada", async () => {
    const espiao = sigeFalso();
    const r = await worker.fetch(pedido({ metodo: "GET", caminho: "/main.html", referencia: "https://malicioso.exemplo/" }), ENV);
    expect(r.status).toBe(200);
    const init = /** @type {RequestInit} */ (/** @type {unknown[]} */ (espiao.mock.calls[0])[1]);
    expect(new Headers(init.headers).get("Referer")).toBe("https://sige.seduc.ce.gov.br/");
  });

  it("pedido grande demais dá 413 sem ler tudo", async () => {
    const espiao = sigeFalso();
    const grande = JSON.stringify({ metodo: "GET", caminho: "/", lixo: "x".repeat(40_000) });
    expect((await worker.fetch(pedido(grande), ENV)).status).toBe(413);
    expect((await worker.fetch(pedido("{}", { "Content-Length": "999999" }), ENV)).status).toBe(413);
    expect(espiao).not.toHaveBeenCalled();
  });

  it("sessão grande demais é recusada", async () => {
    const espiao = sigeFalso();
    const r = await worker.fetch(pedido({ metodo: "GET", caminho: "/" }, { "X-Sige-Sessao": `a=${"x".repeat(9000)}` }), ENV);
    expect(r.status).toBe(400);
    expect(espiao).not.toHaveBeenCalled();
  });

  it("rotas e métodos desconhecidos", async () => {
    expect((await worker.fetch(new Request("https://x/outra", { headers: { Origin: SITE } }), ENV)).status).toBe(404);
    expect((await worker.fetch(new Request("https://x/sige", { headers: { Origin: SITE } }), ENV)).status).toBe(405);
    expect((await worker.fetch(new Request("https://x/saude", { method: "POST", body: "x" }), ENV)).status).toBe(405);
  });

  it("/saude informa o destino fixo", async () => {
    const r = await worker.fetch(new Request("https://x/saude", { headers: { Origin: SITE } }), ENV);
    expect(await r.json()).toEqual({ ok: true, destino: "sige.seduc.ce.gov.br" });
  });

  it("SIGE_BASE fora do SIGE não vira repassador para outro site", async () => {
    const espiao = sigeFalso();
    for (const base of ["https://malicioso.exemplo", "http://sige.seduc.ce.gov.br", "https://seduc.ce.gov.br.malicioso.exemplo"]) {
      const r = await worker.fetch(pedido({ metodo: "GET", caminho: "/" }), { ...ENV, SIGE_BASE: base });
      expect(r.status).toBe(500);
      expect(await r.json()).toEqual({ erro: "interno", mensagem: "Falha no intermediário." });
    }
    expect(espiao).not.toHaveBeenCalled();
  });
});

describe("limites de uso", () => {
  /** @param {string} ip */
  const login = (ip) => pedido(LOGIN, { "CF-Connecting-IP": ip });

  it("tentativas de login por IP: 5 por minuto e 10 a cada 15 minutos", async () => {
    const espiao = sigeFalso();
    for (let i = 0; i < LIMITES.loginsPorMinuto; i++) expect((await worker.fetch(login("1.1.1.1"), ENV)).status).toBe(200);
    const barrado = await worker.fetch(login("1.1.1.1"), ENV);
    expect(barrado.status).toBe(429);
    expect(barrado.headers.get("Retry-After")).toBe("60");
    expect(await barrado.json()).toMatchObject({ erro: "limite" });
    expect(espiao).toHaveBeenCalledTimes(LIMITES.loginsPorMinuto); // a 6ª nem chega ao SIGE

    expect((await worker.fetch(login("2.2.2.2"), ENV)).status).toBe(200); // outro IP segue normal

    agora += 61_000; // passou o minuto: mais 5 (total 10 em 15 min)
    for (let i = 0; i < LIMITES.loginsPor15Minutos - LIMITES.loginsPorMinuto; i++) {
      expect((await worker.fetch(login("1.1.1.1"), ENV)).status).toBe(200);
    }
    agora += 61_000; // minuto novo, mas a janela de 15 minutos está cheia
    expect((await worker.fetch(login("1.1.1.1"), ENV)).status).toBe(429);
    agora += 15 * 60_000;
    expect((await worker.fetch(login("1.1.1.1"), ENV)).status).toBe(200);
  });

  it("logins somando todos os IPs: no máximo 30 por minuto", async () => {
    sigeFalso();
    for (let i = 0; i < LIMITES.loginsTotaisPorMinuto; i++) expect((await worker.fetch(login(`10.0.0.${i}`), ENV)).status).toBe(200);
    expect((await worker.fetch(login("10.0.1.1"), ENV)).status).toBe(429);
  });

  it("abrir a tela de login (sem senha) não conta como tentativa", async () => {
    sigeFalso();
    const tela = { metodo: "POST", caminho: "/login.asp", campos: [["nrAcesso", "1"]] };
    for (let i = 0; i < 10; i++) expect((await worker.fetch(pedido(tela, { "CF-Connecting-IP": "3.3.3.3" }), ENV)).status).toBe(200);
  });

  it("pedidos em geral: 60 por minuto por IP", async () => {
    sigeFalso();
    const ler = () => pedido({ metodo: "GET", caminho: "/main.html" }, { "CF-Connecting-IP": "4.4.4.4" });
    for (let i = 0; i < LIMITES.pedidosPorMinuto; i++) expect((await worker.fetch(ler(), ENV)).status).toBe(200);
    expect((await worker.fetch(ler(), ENV)).status).toBe(429);
    agora += 60_001;
    expect((await worker.fetch(ler(), ENV)).status).toBe(200);
  });

  it("usa os limites da Cloudflare quando configurados (e a memória se eles falharem)", async () => {
    const espiao = sigeFalso();
    const negar = { limit: vi.fn(async () => ({ success: false })) };
    const r = await worker.fetch(pedido({ metodo: "GET", caminho: "/" }), { ...ENV, LIMITE_PEDIDOS: negar });
    expect(r.status).toBe(429);
    expect(negar.limit).toHaveBeenCalledWith({ key: "p:desconhecido" });
    expect(espiao).not.toHaveBeenCalled();

    const quebrado = { limit: vi.fn(async () => Promise.reject(new Error("fora do ar"))) };
    expect((await worker.fetch(pedido({ metodo: "GET", caminho: "/" }), { ...ENV, LIMITE_PEDIDOS: quebrado })).status).toBe(200);
  });

  it("Limitador guarda poucas chaves e informa a espera", () => {
    const l = new Limitador(2, 10_000, 3);
    expect(l.consumir("a", 0)).toBe(0);
    expect(l.consumir("a", 1000)).toBe(0);
    expect(l.consumir("a", 2000)).toBe(8); // libera em 10 s após o 1º uso
    for (const c of ["b", "c", "d", "e"]) l.consumir(c, 3000);
    expect(l.usos.size).toBe(3);
  });
});

describe("repasse ao SIGE", () => {
  it("faz o login como um navegador: Latin-1, cookies, redirecionamento e sessão devolvida", async () => {
    /** @type {{ url: string, metodo: string, cookie: string | null, corpo: string | null, tipo: string | null }[]} */
    const chamadas = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (/** @type {URL} */ url, /** @type {RequestInit} */ init) => {
        const h = new Headers(init.headers);
        chamadas.push({
          url: String(url),
          metodo: String(init.method),
          cookie: h.get("Cookie"),
          corpo: typeof init.body === "string" ? init.body : null,
          tipo: h.get("Content-Type"),
        });
        if (chamadas.length === 1) {
          return respostaSige(302, "", [
            ["Location", "/academico/inicio.asp"],
            ["Set-Cookie", "ASPSESSIONIDX=novo; path=/"],
            ["Set-Cookie", "TS01=rotacionado; Path=/; Secure; HttpOnly; SameSite=Strict"],
          ]);
        }
        return respostaSige(200, "<html>Bem-vindo</html>");
      }),
    );

    const r = await worker.fetch(
      pedido(
        {
          metodo: "POST",
          caminho: "/login.asp",
          referencia: "/login.asp",
          campos: [
            ["nm_Login", "joão silva"],
            ["nm_Senha", "€x"],
          ],
        },
        { "X-Sige-Sessao": "ASPSESSIONIDX=antigo; TS01=abc" },
      ),
      ENV,
    );

    expect(r.status).toBe(200);
    expect(await r.text()).toBe("<html>Bem-vindo</html>");
    expect(r.headers.get("X-Sige-Status")).toBe("200");
    expect(r.headers.get("X-Sige-Url")).toBe("/academico/inicio.asp");
    expect(r.headers.get("X-Sige-Sessao")).toBe("ASPSESSIONIDX=novo; TS01=rotacionado");
    expect(r.headers.get("Access-Control-Expose-Headers")).toContain("X-Sige-Sessao");
    expect(r.headers.get("Cache-Control")).toBe("no-store");

    expect(chamadas).toHaveLength(2);
    expect(chamadas[0]).toMatchObject({
      url: "https://sige.seduc.ce.gov.br/login.asp",
      metodo: "POST",
      cookie: "ASPSESSIONIDX=antigo; TS01=abc",
      tipo: "application/x-www-form-urlencoded",
      corpo: "nm_Login=jo%E3o+silva&nm_Senha=%26%238364%3Bx",
    });
    // 302 após POST vira GET, já com os cookies novos
    expect(chamadas[1]).toMatchObject({
      url: "https://sige.seduc.ce.gov.br/academico/inicio.asp",
      metodo: "GET",
      cookie: "ASPSESSIONIDX=novo; TS01=rotacionado",
      corpo: null,
    });
  });

  it("não segue redirecionamento para fora do SIGE", async () => {
    const espiao = vi.fn(async () => respostaSige(302, "", [["Location", "https://malicioso.exemplo/roubo"]]));
    vi.stubGlobal("fetch", espiao);
    const r = await worker.fetch(pedido({ metodo: "GET", caminho: "/main.html" }), ENV);
    expect(espiao).toHaveBeenCalledTimes(1);
    expect(r.headers.get("X-Sige-Status")).toBe("302");
    expect(r.headers.get("X-Sige-Url")).toBe("/main.html");
  });

  it("para depois de 5 redirecionamentos", async () => {
    const espiao = vi.fn(async () => respostaSige(302, "", [["Location", "/loop.asp"]]));
    vi.stubGlobal("fetch", espiao);
    const r = await worker.fetch(pedido({ metodo: "GET", caminho: "/loop.asp" }), ENV);
    expect(espiao).toHaveBeenCalledTimes(6);
    expect(r.headers.get("X-Sige-Status")).toBe("302");
  });

  it("recusa resposta grande demais sem guardá-la inteira", async () => {
    const pedaco = new Uint8Array(1024 * 1024);
    let enviados = 0;
    const fluxo = new ReadableStream({
      pull(controle) {
        enviados++;
        if (enviados > 50) controle.close();
        else controle.enqueue(pedaco);
      },
    });
    vi.stubGlobal("fetch", vi.fn(async () => new Response(fluxo, { status: 200 })));
    const r = await worker.fetch(pedido({ metodo: "GET", caminho: "/" }), ENV);
    expect(r.status).toBe(502);
    expect(await r.json()).toMatchObject({ erro: "resposta_grande" });
    expect(enviados).toBeLessThan(10); // parou logo depois de passar de 5 MB

    vi.stubGlobal("fetch", vi.fn(async () => new Response("x", { status: 200, headers: { "Content-Length": String(6 * 1024 * 1024) } })));
    expect((await worker.fetch(pedido({ metodo: "GET", caminho: "/" }), ENV)).status).toBe(502);
  });

  it("traduz falhas de rede e tempo esgotado em mensagens claras", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Promise.reject(new TypeError("falha de rede"))));
    const falha = await worker.fetch(pedido({ metodo: "GET", caminho: "/" }), ENV);
    expect(falha.status).toBe(502);
    expect(await falha.json()).toMatchObject({ erro: "falha_sige" });

    const tempo = new Error("tempo");
    tempo.name = "TimeoutError";
    vi.stubGlobal("fetch", vi.fn(async () => Promise.reject(tempo)));
    const lento = await worker.fetch(pedido({ metodo: "GET", caminho: "/" }), ENV);
    expect(lento.status).toBe(504);
  });
});

describe("cookies e formulário", () => {
  it("lê, atualiza e remove cookies", () => {
    const pote = lerCookies("a=1; b=2; inválido; =x");
    expect([...pote]).toEqual([
      ["a", "1"],
      ["b", "2"],
    ]);
    const h = new Headers();
    h.append("Set-Cookie", "a=9; Path=/");
    h.append("Set-Cookie", "b=; Max-Age=0");
    h.append("Set-Cookie", "c=3; Expires=Thu, 01 Jan 1970 00:00:00 GMT");
    h.append("Set-Cookie", "d=4; HttpOnly");
    aplicarSetCookie(pote, h);
    expect(Object.fromEntries(pote)).toEqual({ a: "9", d: "4" });
  });

  it("descarta cookies fora do padrão (não viram cabeçalho injetado)", () => {
    expect(Object.fromEntries(lerCookies('a=b c; d=ok; e=x,y; f="aspas"; g h=1; i=' + "x".repeat(5000)))).toEqual({ d: "ok", f: '"aspas"' });
    const pote = new Map();
    const h = new Headers();
    h.append("Set-Cookie", "bom=1");
    h.append("Set-Cookie", "ruim=a b");
    h.append("Set-Cookie", "na[me]=1");
    aplicarSetCookie(pote, h);
    expect(Object.fromEntries(pote)).toEqual({ bom: "1" });
  });

  it("codifica como o navegador numa página ISO-8859-1", () => {
    expect(
      codificarFormulario([
        ["nr_Codigo", "1"],
        ["x", "a b&c=d/ç"],
      ]),
    ).toBe("nr_Codigo=1&x=a+b%26c%3Dd%2F%E7");
  });
});
