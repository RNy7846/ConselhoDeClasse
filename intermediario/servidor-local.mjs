// Roda o intermediário no seu computador (sem Cloudflare), para testar o painel localmente ou
// como plano B quando o firewall do SIGE recusa a Cloudflare:
//   node servidor-local.mjs
// Por padrão escuta em http://localhost:8787 e aceita o painel em http://localhost:5173 e 4173.
// Variáveis: PORTA, ORIGENS_PERMITIDAS, SIGE_BASE.
//
// Proteções além das do worker.js:
// - escuta só no próprio computador (localhost), nunca na rede;
// - recusa pedidos cujo cabeçalho Host não seja localhost (bloqueia "DNS rebinding": um site
//   malicioso que aponta o próprio domínio para 127.0.0.1 para falar com este servidor);
// - o IP usado nos limites de uso é o da conexão, não um cabeçalho que o cliente possa inventar;
// - tempos limite curtos para cabeçalhos e pedidos.
import { createServer } from "node:http";
import { Readable } from "node:stream";
import { pathToFileURL } from "node:url";

import { criarIntermediario } from "./worker.js";

const NOMES_LOCAIS = ["localhost", "127.0.0.1", "[::1]"];
// Cabeçalhos que o cliente não pode repassar ao intermediário.
const DESCARTADOS = new Set(["host", "connection", "cf-connecting-ip", "x-forwarded-for", "x-real-ip", "forwarded"]);

/**
 * @param {string | undefined} host
 * @param {number} porta
 */
export function hostPermitido(host, porta) {
  return NOMES_LOCAIS.some((nome) => (host ?? "").toLowerCase() === `${nome}:${porta}`);
}

/**
 * @param {{ env: Record<string, unknown>, intermediario?: { fetch(r: Request, env: any): Promise<Response> } }} opcoes
 */
export function criarServidor({ env, intermediario = criarIntermediario() }) {
  const servidor = createServer({ maxHeaderSize: 16 * 1024 }, async (req, res) => {
    try {
      const endereco = servidor.address();
      const porta = typeof endereco === "object" && endereco ? endereco.port : 0;
      if (!hostPermitido(req.headers.host, porta)) {
        res.writeHead(421, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
        res.end('{"erro":"host_invalido","mensagem":"Use http://localhost para falar com o intermediário local."}');
        return;
      }
      /** @type {Record<string, string>} */
      const cabecalhos = {};
      for (const [nome, valor] of Object.entries(req.headers)) {
        if (valor === undefined || DESCARTADOS.has(nome)) continue;
        cabecalhos[nome] = Array.isArray(valor) ? valor.join(", ") : valor;
      }
      cabecalhos["cf-connecting-ip"] = req.socket.remoteAddress ?? "local";
      const corpo = req.method === "GET" || req.method === "HEAD" || req.method === "OPTIONS" ? undefined : Readable.toWeb(req);
      const request = new Request(`http://localhost:${porta}${req.url}`, {
        method: req.method,
        headers: cabecalhos,
        body: /** @type {ReadableStream | undefined} */ (corpo),
        duplex: "half",
      });
      const resposta = await intermediario.fetch(request, env);
      res.writeHead(resposta.status, Object.fromEntries(resposta.headers));
      res.end(Buffer.from(await resposta.arrayBuffer()));
    } catch {
      // Nada de detalhes no log: o pedido pode conter credenciais do SIGE.
      if (!res.headersSent) res.writeHead(500, { "Content-Type": "application/json; charset=utf-8" });
      res.end('{"erro":"interno","mensagem":"Falha no intermediário local."}');
    }
  });
  servidor.headersTimeout = 10_000;
  servidor.requestTimeout = 40_000;
  return servidor;
}

// Executado diretamente (npm run local): sobe o servidor.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const porta = Number(process.env.PORTA ?? 8787);
  const env = {
    ORIGENS_PERMITIDAS: process.env.ORIGENS_PERMITIDAS ?? "http://localhost:5173,http://localhost:4173",
    SIGE_BASE: process.env.SIGE_BASE,
  };
  criarServidor({ env }).listen(porta, "localhost", () => {
    console.log(`Intermediário local em http://localhost:${porta} (origens: ${env.ORIGENS_PERMITIDAS})`);
  });
}
