// Regras de segurança do site, usadas no build (vite.config.ts) e no navegador.
// Detalhes de cada proteção em SEGURANCA.md, na raiz do projeto.

const HOSTS_LOCAIS = new Set(["localhost", "127.0.0.1", "[::1]"]);

/** Nome da única política de Trusted Types do site (ver tiposConfiaveis.ts). */
export const POLITICA_TT = "sige-html";

/**
 * Confere o endereço do intermediário: https (ou http só no próprio computador, para o plano B),
 * sem usuário, senha, consulta ou fragmento. Devolve o endereço sem barra no final.
 */
export function validarIntermediario(endereco: string): string {
  let url: URL;
  try {
    url = new URL(endereco.trim());
  } catch {
    throw new Error("o endereço do intermediário não é uma URL válida.");
  }
  const local = HOSTS_LOCAIS.has(url.hostname);
  if (url.protocol !== "https:" && !(url.protocol === "http:" && local)) {
    throw new Error("o intermediário precisa usar https (http só em localhost, no plano B).");
  }
  if (url.username || url.password) throw new Error("o endereço do intermediário não pode ter usuário ou senha.");
  if (url.search || url.hash) throw new Error("o endereço do intermediário não pode ter ? nem #.");
  return url.toString().replace(/\/+$/, "");
}

/**
 * Política de segurança de conteúdo (CSP) do site publicado. Tudo é proibido, menos:
 * o próprio código e estilos do site, imagens dele (e data:), e conexões só com o intermediário.
 * Trusted Types: nenhum HTML em texto chega ao DOM, exceto pela política POLITICA_TT.
 */
export function montarCsp(intermediario: string | null): string {
  const origem = intermediario ? new URL(intermediario).origin : null;
  return [
    "default-src 'none'",
    "script-src 'self'",
    "style-src 'self'",
    "img-src 'self' data:",
    "font-src 'self'",
    `connect-src ${origem ?? "'none'"}`,
    "base-uri 'none'",
    "form-action 'none'",
    "object-src 'none'",
    "frame-src 'none'",
    "worker-src 'none'",
    "require-trusted-types-for 'script'",
    `trusted-types ${POLITICA_TT}`,
  ].join("; ");
}

/**
 * O site está dentro de uma moldura (iframe) de outra página? O GitHub Pages não permite o
 * cabeçalho que proíbe isso, então o painel se recusa a funcionar emoldurado (evita que um site
 * falso sobreponha botões ao formulário de login: "clickjacking").
 */
export function estaEmMoldura(janela: { top: unknown; self: unknown }): boolean {
  try {
    return janela.top !== janela.self;
  } catch {
    return true;
  }
}
