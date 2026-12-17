// Reconhecimento das páginas do SIGE Escola (ASP clássico, ISO-8859-1, frames).

import { lerHtmlInerte } from "../lib/tiposConfiaveis";
import { ErroSige, type PaginaSige } from "./cliente";

/** Documento inerte (sem scripts, sem carregar nada), só para leitura. */
export function documento(html: string): Document {
  return lerHtmlInerte(html);
}

/** Página de bloqueio do firewall do SIGE (F5): "Request Rejected … support ID". */
export function ehBloqueioFirewall(html: string): boolean {
  return /request\s+rejected|requested\s+url\s+was\s+rejected/i.test(html) && /support\s+id/i.test(html);
}

export function temCaptcha(html: string): boolean {
  return /g-recaptcha|recaptcha\/api|hcaptcha|turnstile|captcha/i.test(html);
}

/** Tela de login do SIGE: tem o campo de senha `nm_Senha`. */
export function ehTelaLogin(html: string): boolean {
  return /name\s*=\s*["']?nm_Senha\b/i.test(html);
}

export function pareceSessaoExpirada(pagina: PaginaSige): boolean {
  return (
    ehTelaLogin(pagina.html) ||
    /sess[ãa]o\s+(expirou|expirada|encerrada|finalizada)|efetue\s+(o\s+)?login\s+novamente/i.test(pagina.html)
  );
}

/** Primeira mensagem de `alert('…')` da página (o SIGE avisa erros de login assim). */
export function mensagemAlerta(html: string): string | null {
  const achado = /\balert\s*\(\s*(["'])((?:\\.|(?!\1).)*)\1\s*\)/is.exec(html);
  if (!achado?.[2]) return null;
  const texto = achado[2]
    .replace(/\\n/g, " ")
    .replace(/\\(["'\\])/g, "$1")
    .replace(/<[^>]*>/g, "")
    .replace(/\s+/g, " ")
    .trim();
  return texto || null;
}

/** Erros que valem para qualquer página: firewall e CAPTCHA. */
export function verificarPagina(pagina: PaginaSige): void {
  if (ehBloqueioFirewall(pagina.html)) {
    throw new ErroSige(
      "bloqueado",
      "O firewall do SIGE recusou o acesso pelo intermediário. Isso costuma acontecer quando a requisição vem de um servidor " +
        "na nuvem. Tente mais tarde ou rode o intermediário num computador da escola (veja o guia).",
    );
  }
  if (temCaptcha(pagina.html)) {
    throw new ErroSige("captcha", "O SIGE pediu uma verificação “não sou um robô”. Entre no SIGE oficial pelo navegador e tente de novo mais tarde.");
  }
  if (pagina.status >= 500) throw new ErroSige("rede", `O SIGE está com problemas agora (HTTP ${pagina.status}). Tente mais tarde.`);
}

export interface FormularioLogin {
  acao: string; // caminho relativo ao SIGE
  /** Campos na ordem do documento; os objetos `papel` marcam onde entram usuário, senha, rede e o clique. */
  campos: ([string, string] | { papel: "usuario" | "senha" | "rede" | "clique"; nome: string })[];
  maxUsuario: number;
  maxSenha: number;
}

/** Resolve o `action` de um formulário como caminho do SIGE ("" = a própria página). */
export function resolverCaminho(acao: string | null, paginaAtual: string): string {
  const base = new URL(paginaAtual, "https://sige.invalido");
  const destino = new URL(acao?.trim() || base.pathname + base.search, base);
  if (destino.origin !== base.origin) throw new ErroSige("pagina_inesperada", "O formulário do SIGE aponta para outro site.");
  return destino.pathname + destino.search;
}

/** Lê o formulário que contém o campo de senha `nm_Senha`. */
export function lerFormularioLogin(pagina: PaginaSige): FormularioLogin | null {
  const doc = documento(pagina.html);
  const senha = doc.querySelector<HTMLInputElement>("input[name='nm_Senha' i]");
  const form = senha?.form ?? senha?.closest("form");
  if (!form || !senha) return null;

  const campos: FormularioLogin["campos"] = [];
  let redeIncluida = false;
  let maxUsuario = 20;
  for (const el of Array.from(form.querySelectorAll<HTMLInputElement | HTMLSelectElement>("input, select"))) {
    const nome = el.getAttribute("name") ?? "";
    const tipo = (el.getAttribute("type") ?? "text").toLowerCase();
    if (el instanceof HTMLSelectElement) {
      if (nome) campos.push([nome, el.value]);
      continue;
    }
    if (tipo === "image") {
      campos.push({ papel: "clique", nome });
    } else if (/^nm_senha$/i.test(nome)) {
      campos.push({ papel: "senha", nome });
    } else if (/^nm_login$/i.test(nome)) {
      maxUsuario = Number(el.getAttribute("maxlength")) || maxUsuario;
      campos.push({ papel: "usuario", nome });
    } else if (/^nr_codigo$/i.test(nome) && tipo === "radio") {
      if (!redeIncluida) campos.push({ papel: "rede", nome });
      redeIncluida = true;
    } else if (!nome || tipo === "submit" || tipo === "button" || tipo === "reset" || tipo === "file") {
      continue;
    } else if (tipo === "checkbox" || tipo === "radio") {
      if (el.hasAttribute("checked")) campos.push([nome, el.getAttribute("value") ?? "on"]);
    } else {
      campos.push([nome, el.getAttribute("value") ?? ""]);
    }
  }
  if (!campos.some((c) => !Array.isArray(c) && c.papel === "usuario")) return null;
  return {
    acao: resolverCaminho(form.getAttribute("action"), pagina.url),
    campos,
    maxUsuario,
    maxSenha: Number(senha.getAttribute("maxlength")) || 15,
  };
}
