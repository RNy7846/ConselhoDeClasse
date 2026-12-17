import { request } from "node:http";
import { afterEach, describe, expect, it } from "vitest";

import { criarServidor, hostPermitido } from "./servidor-local.mjs";

/** @type {import("node:http").Server | null} */
let servidor = null;
afterEach(async () => {
  await new Promise((ok) => (servidor ? servidor.close(ok) : ok(undefined)));
  servidor = null;
});

/** Sobe o servidor numa porta livre com um intermediário falso que ecoa o que recebeu. */
async function subir() {
  const falso = {
    async fetch(/** @type {Request} */ r) {
      return Response.json({ ip: r.headers.get("CF-Connecting-IP"), xff: r.headers.get("X-Forwarded-For") });
    },
  };
  servidor = criarServidor({ env: {}, intermediario: falso });
  await new Promise((ok) => servidor?.listen(0, "127.0.0.1", () => ok(undefined)));
  const endereco = servidor.address();
  return typeof endereco === "object" && endereco ? endereco.port : 0;
}

/**
 * @param {number} porta
 * @param {Record<string, string>} cabecalhos
 * @returns {Promise<{ status: number, corpo: string }>}
 */
function pedir(porta, cabecalhos) {
  return new Promise((ok, falha) => {
    const r = request({ host: "127.0.0.1", port: porta, path: "/saude", headers: cabecalhos }, (res) => {
      let corpo = "";
      res.on("data", (d) => (corpo += d));
      res.on("end", () => ok({ status: res.statusCode ?? 0, corpo }));
    });
    r.on("error", falha);
    r.end();
  });
}

describe("servidor local", () => {
  it("só aceita Host do próprio computador", () => {
    expect(hostPermitido("localhost:8787", 8787)).toBe(true);
    expect(hostPermitido("127.0.0.1:8787", 8787)).toBe(true);
    expect(hostPermitido("[::1]:8787", 8787)).toBe(true);
    expect(hostPermitido("malicioso.exemplo:8787", 8787)).toBe(false);
    expect(hostPermitido("localhost:9999", 8787)).toBe(false);
    expect(hostPermitido(undefined, 8787)).toBe(false);
  });

  it("recusa DNS rebinding (Host de outro domínio apontado para 127.0.0.1)", async () => {
    const porta = await subir();
    const r = await pedir(porta, { Host: `malicioso.exemplo:${porta}` });
    expect(r.status).toBe(421);
  });

  it("usa o IP da conexão e descarta IPs informados pelo cliente", async () => {
    const porta = await subir();
    const r = await pedir(porta, { Host: `localhost:${porta}`, "CF-Connecting-IP": "9.9.9.9", "X-Forwarded-For": "9.9.9.9" });
    expect(r.status).toBe(200);
    expect(JSON.parse(r.corpo)).toEqual({ ip: "127.0.0.1", xff: null });
  });
});
