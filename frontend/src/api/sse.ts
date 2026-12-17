// Leitura do stream SSE da sincronização via fetch (permite enviar o cabeçalho Authorization,
// o que o EventSource nativo não faz). Reconecta com Last-Event-ID até o evento "fim".

import { cabecalhosAuth, erroDaResposta, ErroApi, montarUrl } from "./cliente";
import type { EventoSync } from "./tipos";

export interface MensagemSse {
  id?: string;
  evento: string;
  dados: string;
}

/** Parser incremental do formato text/event-stream (WHATWG). */
export class ParserSse {
  private resto = "";
  private id: string | undefined;
  private evento = "";
  private dados: string[] = [];
  retryMs: number | undefined;

  alimentar(trecho: string): MensagemSse[] {
    const saida: MensagemSse[] = [];
    const texto = this.resto + trecho;
    const linhas = texto.split(/\r\n|\r|\n/);
    this.resto = linhas.pop() ?? "";
    for (const linha of linhas) {
      if (linha === "") {
        if (this.dados.length) {
          saida.push({ id: this.id, evento: this.evento || "message", dados: this.dados.join("\n") });
        }
        this.evento = "";
        this.dados = [];
        continue;
      }
      if (linha.startsWith(":")) continue; // comentário / keepalive
      const pos = linha.indexOf(":");
      const campo = pos === -1 ? linha : linha.slice(0, pos);
      let valor = pos === -1 ? "" : linha.slice(pos + 1);
      if (valor.startsWith(" ")) valor = valor.slice(1);
      if (campo === "data") this.dados.push(valor);
      else if (campo === "event") this.evento = valor;
      else if (campo === "id" && !valor.includes("\0")) this.id = valor;
      else if (campo === "retry" && /^\d+$/.test(valor)) this.retryMs = Number(valor);
    }
    return saida;
  }

  get ultimoId(): string | undefined {
    return this.id;
  }
}

interface OpcoesAcompanhamento {
  aoEvento: (evento: EventoSync) => void;
  aoReconectar?: (tentativa: number) => void;
  sinal: AbortSignal;
  maxTentativas?: number;
}

const esperar = (ms: number, sinal: AbortSignal) =>
  new Promise<void>((resolve) => {
    const t = setTimeout(resolve, ms);
    sinal.addEventListener("abort", () => {
      clearTimeout(t);
      resolve();
    });
  });

/** Acompanha o job até o evento "fim" (resolve) ou até o abort. Erros HTTP rejeitam. */
export async function acompanharSync(jobId: string, opcoes: OpcoesAcompanhamento): Promise<void> {
  const { aoEvento, aoReconectar, sinal, maxTentativas = 20 } = opcoes;
  let ultimoId: string | undefined;
  let retryMs = 3000;
  let tentativa = 0;

  while (!sinal.aborted) {
    const parser = new ParserSse();
    let terminou = false;
    try {
      const resposta = await fetch(montarUrl(`/sync/${jobId}/stream`), {
        headers: {
          Accept: "text/event-stream",
          ...cabecalhosAuth(),
          ...(ultimoId ? { "Last-Event-ID": ultimoId } : {}),
        },
        signal: sinal,
      });
      if (!resposta.ok) throw await erroDaResposta(resposta);
      if (!resposta.body) throw new ErroApi(0, "Navegador sem suporte a streaming.");
      tentativa = 0;
      const leitor = resposta.body.pipeThrough(new TextDecoderStream()).getReader();
      for (;;) {
        const { value, done } = await leitor.read();
        if (done) break;
        for (const msg of parser.alimentar(value)) {
          if (msg.id) ultimoId = msg.id;
          const evento = JSON.parse(msg.dados) as EventoSync;
          aoEvento(evento);
          if (evento.tipo === "fim") terminou = true;
        }
        if (parser.retryMs) retryMs = parser.retryMs;
        if (terminou) {
          await leitor.cancel();
          return;
        }
      }
    } catch (e) {
      if (sinal.aborted) return;
      if (e instanceof ErroApi && e.status !== 0) throw e;
    }
    if (terminou || sinal.aborted) return;
    tentativa += 1;
    if (tentativa > maxTentativas) {
      throw new ErroApi(0, "A conexão com o acompanhamento ao vivo caiu repetidas vezes.", "rede");
    }
    aoReconectar?.(tentativa);
    await esperar(Math.min(retryMs * tentativa, 15000), sinal);
  }
}
