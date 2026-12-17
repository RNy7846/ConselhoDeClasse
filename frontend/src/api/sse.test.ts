import { describe, expect, it } from "vitest";

import { ParserSse } from "./sse";

describe("ParserSse", () => {
  it("monta eventos completos com id, tipo e dados", () => {
    const p = new ParserSse();
    const msgs = p.alimentar('retry: 3000\n\nid: 7\nevent: progresso\ndata: {"seq":7}\n\n');
    expect(msgs).toEqual([{ id: "7", evento: "progresso", dados: '{"seq":7}' }]);
    expect(p.retryMs).toBe(3000);
    expect(p.ultimoId).toBe("7");
  });

  it("junta trechos quebrados no meio da linha e ignora keepalive", () => {
    const p = new ParserSse();
    expect(p.alimentar("id: 1\nda")).toEqual([]);
    expect(p.alimentar('ta: {"a":')).toEqual([]);
    expect(p.alimentar('1}\n\n: keepalive\n\n')).toEqual([{ id: "1", evento: "message", dados: '{"a":1}' }]);
  });

  it("aceita CRLF e várias linhas de data", () => {
    const p = new ParserSse();
    const msgs = p.alimentar("event: log\r\ndata: linha 1\r\ndata: linha 2\r\n\r\n");
    expect(msgs).toEqual([{ id: undefined, evento: "log", dados: "linha 1\nlinha 2" }]);
  });
});
