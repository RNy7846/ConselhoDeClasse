// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";

import { ClienteSige, ErroSige } from "../sige/cliente";
import { esperaAposFalhas } from "../sige/login";
import { POLITICA_TT, estaEmMoldura, montarCsp, validarIntermediario } from "./seguranca";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
});

describe("endereço do intermediário", () => {
  it("aceita https e, no plano B, http só no próprio computador", () => {
    expect(validarIntermediario(" https://sige-intermediario.escola.workers.dev/ ")).toBe("https://sige-intermediario.escola.workers.dev");
    expect(validarIntermediario("http://localhost:8787")).toBe("http://localhost:8787");
    expect(validarIntermediario("http://127.0.0.1:8787")).toBe("http://127.0.0.1:8787");
  });

  it.each([
    ["http fora do localhost", "http://intermediario.exemplo"],
    ["outro protocolo", "ftp://intermediario.exemplo"],
    ["javascript:", "javascript:alert(1)"],
    ["usuário e senha", "https://user:senha@intermediario.exemplo"],
    ["consulta", "https://intermediario.exemplo/?x=1"],
    ["fragmento", "https://intermediario.exemplo/#x"],
    ["texto qualquer", "intermediario"],
    ["localhost disfarçado", "http://localhost.malicioso.exemplo"],
  ])("recusa %s", (_nome, endereco) => {
    expect(() => validarIntermediario(endereco)).toThrow();
  });

  it("o cliente do SIGE também recusa endereços inseguros", () => {
    expect(() => new ClienteSige("http://intermediario.exemplo")).toThrow(ErroSige);
  });
});

describe("política de segurança de conteúdo (CSP)", () => {
  const diretivas = (csp: string) => new Map(csp.split("; ").map((d) => [d.split(" ")[0], d.split(" ").slice(1).join(" ")]));

  it("só o próprio código, sem inline nem eval, e conexão só com o intermediário", () => {
    const csp = montarCsp("https://sige-intermediario.escola.workers.dev");
    const d = diretivas(csp);
    expect(d.get("default-src")).toBe("'none'");
    expect(d.get("script-src")).toBe("'self'");
    expect(d.get("style-src")).toBe("'self'");
    expect(d.get("connect-src")).toBe("https://sige-intermediario.escola.workers.dev");
    expect(d.get("form-action")).toBe("'none'");
    expect(d.get("base-uri")).toBe("'none'");
    expect(d.get("object-src")).toBe("'none'");
    expect(d.get("frame-src")).toBe("'none'");
    expect(d.get("require-trusted-types-for")).toBe("'script'");
    expect(d.get("trusted-types")).toBe(POLITICA_TT);
    expect(csp).not.toMatch(/unsafe|\*|blob:|http:\/\/(?!localhost)/);
  });

  it("sem intermediário, nenhuma conexão é permitida", () => {
    expect(diretivas(montarCsp(null)).get("connect-src")).toBe("'none'");
  });
});

describe("moldura (clickjacking)", () => {
  it("detecta o painel dentro de outra página", () => {
    const janela = {};
    expect(estaEmMoldura({ top: janela, self: janela })).toBe(false);
    expect(estaEmMoldura({ top: {}, self: janela })).toBe(true);
    const bloqueada = {
      self: janela,
      get top(): unknown {
        throw new Error("acesso negado");
      },
    };
    expect(estaEmMoldura(bloqueada)).toBe(true);
  });
});

describe("Trusted Types", () => {
  it("lê as páginas do SIGE só pela política do painel, registrada uma única vez", async () => {
    const createHTML = vi.fn((s: string) => s);
    const createPolicy = vi.fn((_nome: string, regras: { createHTML(s: string): string }) => ({ createHTML: (s: string) => (createHTML(s), regras.createHTML(s)) }));
    vi.stubGlobal("trustedTypes", { createPolicy });
    const { iniciarTiposConfiaveis, lerHtmlInerte } = await import("./tiposConfiaveis");
    iniciarTiposConfiaveis();
    const doc = lerHtmlInerte("<p>Olá</p><script>window.invadido = true</script>");
    lerHtmlInerte("<p>de novo</p>");
    expect(createPolicy).toHaveBeenCalledTimes(1);
    expect(createPolicy.mock.calls[0]?.[0]).toBe(POLITICA_TT);
    expect(createHTML).toHaveBeenCalledTimes(2);
    expect(doc.querySelector("p")?.textContent).toBe("Olá");
    expect((window as unknown as { invadido?: boolean }).invadido).toBeUndefined(); // o documento é inerte
  });

  it("sem suporte no navegador, lê direto", async () => {
    const { lerHtmlInerte } = await import("./tiposConfiaveis");
    expect(lerHtmlInerte("<b>x</b>").querySelector("b")?.textContent).toBe("x");
  });
});

describe("pausa depois de senhas erradas", () => {
  it("nada até a 2ª; depois 1, 2, 4… minutos, no máximo 15", () => {
    expect([0, 1, 2].map(esperaAposFalhas)).toEqual([0, 0, 0]);
    expect([3, 4, 5, 6].map(esperaAposFalhas)).toEqual([60_000, 120_000, 240_000, 480_000]);
    expect(esperaAposFalhas(20)).toBe(15 * 60_000);
  });
});

describe("cliente do intermediário", () => {
  const semEspera = { pausaMs: 0, esperar: async () => {} };
  const resposta = (status: number, corpo: unknown, cabecalhos: Record<string, string> = {}) =>
    new Response(typeof corpo === "string" ? corpo : JSON.stringify(corpo), { status, headers: cabecalhos });

  it("limite de uso (429) vira erro próprio e não é repetido", async () => {
    const f = vi.fn(async () => resposta(429, { erro: "limite", mensagem: "Muitas tentativas de login seguidas." }));
    const cliente = new ClienteSige("https://i.exemplo", { ...semEspera, fetch: f });
    await expect(cliente.pedir({ metodo: "GET", caminho: "/" })).rejects.toMatchObject({ codigo: "limite", message: "Muitas tentativas de login seguidas." });
    expect(f).toHaveBeenCalledTimes(1);
  });

  it("ação bloqueada pelo intermediário mostra o motivo (não confunde com site não autorizado)", async () => {
    const f = vi.fn(async () => resposta(403, { erro: "acao_proibida", mensagem: "O painel só lê o SIGE." }));
    const cliente = new ClienteSige("https://i.exemplo", { ...semEspera, fetch: f });
    await expect(cliente.pedir({ metodo: "GET", caminho: "/excluir.asp" })).rejects.toMatchObject({ message: "O painel só lê o SIGE." });
  });

  it("pede sem cookies, sem referer e sem seguir redirecionamentos", async () => {
    const f = vi.fn(async (_url: string, _init: RequestInit) => resposta(200, "<html></html>", { "X-Sige-Status": "200", "X-Sige-Url": "/main.html" }));
    const cliente = new ClienteSige("https://i.exemplo", { ...semEspera, fetch: f as unknown as typeof fetch });
    await cliente.pedir({ metodo: "GET", caminho: "/main.html" });
    expect(f.mock.calls[0]?.[1]).toMatchObject({ credentials: "omit", referrerPolicy: "no-referrer", redirect: "error", mode: "cors", cache: "no-store" });
  });

  it("ignora endereço final que não seja do SIGE e sessão grande demais", async () => {
    const f = vi.fn(async () =>
      resposta(200, "<html></html>", { "X-Sige-Status": "200", "X-Sige-Url": "https://malicioso.exemplo/x", "X-Sige-Sessao": `a=${"x".repeat(9000)}` }),
    );
    const cliente = new ClienteSige("https://i.exemplo", { ...semEspera, fetch: f });
    const pagina = await cliente.pedir({ metodo: "GET", caminho: "/main.html" });
    expect(pagina.url).toBe("/main.html");
    expect(cliente.temSessao).toBe(false);
  });
});
