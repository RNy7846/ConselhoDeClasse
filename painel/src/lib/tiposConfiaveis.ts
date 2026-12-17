// Trusted Types: no site publicado, a CSP proíbe entregar HTML em texto a qualquer ponto do DOM
// que o interprete (innerHTML, DOMParser…). Se um dia um texto malicioso vindo do SIGE escapar
// das outras defesas, o navegador recusa em vez de executar.
//
// A única exceção é esta política, usada só para LER as páginas do SIGE com DOMParser: o
// documento resultante é inerte (não roda scripts nem carrega nada) e nunca é inserido na tela;
// o painel só extrai textos dele, que o React exibe escapados.

import { POLITICA_TT } from "./seguranca";

interface PoliticaTT {
  createHTML(entrada: string): unknown;
}
interface FabricaTT {
  createPolicy(nome: string, regras: { createHTML(entrada: string): string }): PoliticaTT;
}

let politica: PoliticaTT | null | undefined;

function obterPolitica(): PoliticaTT | null {
  if (politica === undefined) {
    const fabrica = (globalThis as { trustedTypes?: FabricaTT }).trustedTypes;
    politica = fabrica ? fabrica.createPolicy(POLITICA_TT, { createHTML: (entrada) => entrada }) : null;
  }
  return politica;
}

/** Registra a política na abertura do site: depois disso ninguém mais consegue usar o mesmo nome. */
export function iniciarTiposConfiaveis(): void {
  obterPolitica();
}

/** Converte o HTML de uma página do SIGE num documento inerte, só para leitura. */
export function lerHtmlInerte(html: string): Document {
  const p = obterPolitica();
  const entrada = p ? (p.createHTML(html) as string) : html;
  return new DOMParser().parseFromString(entrada, "text/html");
}
