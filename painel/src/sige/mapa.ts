// "Mapa de páginas": a estrutura de uma página do SIGE (frames, links, formulários, tabelas),
// sem os dados. Serve para o usuário explorar o SIGE pelo painel e copiar o mapa para o
// desenvolvedor preparar a leitura automática das turmas.
//
// Anonimização conservadora: números longos, datas, CPF, telefone e e-mail viram marcadores;
// textos que parecem nome de pessoa são ocultados; valores de parâmetros de URL também
// (só ficam nomes de parâmetro e códigos curtos). Valores de campos de formulário nunca entram.

import type { PaginaSige } from "./cliente";
import { documento, resolverCaminho } from "./paginas";

export interface LinkMapa {
  texto: string;
  destino: string; // caminho mascarado, para exibir e copiar
  caminho: string | null; // caminho real, só para abrir pelo painel (nunca copiado)
}

export interface MapaPagina {
  url: string;
  titulo: string | null;
  frames: LinkMapa[];
  links: LinkMapa[];
  formularios: { nome: string | null; metodo: string; acao: string; campos: string[] }[];
  tabelas: { linhas: number; colunas: number; cabecalho: string[] }[];
}

// Palavras de menus e cabeçalhos escolares: textos com elas não são nomes de pessoa.
const VOCABULARIO = (
  "acadêmico academico acesso aluno alunos ano anos ata atas aula aulas avaliação avaliacao bimestre boletim cadastro calendário " +
  "calendario classe código codigo conselho consulta consultar curso data declaração declaracao diário diario disciplina disciplinas " +
  "documento documentos emitir enturmação enturmacao escola escolar etapa falta faltas final frequência frequencia gestão gestao " +
  "histórico historico horário horario imprimir início inicio lançamento lancamento lançar lancar listar mapa matrícula matricula " +
  "média media menu módulo modulo nome nota notas nº período periodo pesquisar professor professores quadro recuperação recuperacao " +
  "relatório relatorio relatórios relatorios rendimento resultado sair secretaria semestre senha série serie situação situacao sistema " +
  "total transferência transferencia trimestre turma turmas turno usuário usuario voltar ajuda alterar trocar selecionar selecione " +
  "estado município municipio regular técnico tecnico ensino médio fundamental integral manhã tarde noite"
).split(" ");
const CONECTIVOS = new Set(["de", "da", "do", "das", "dos", "e"]);
const PERIGOSOS = /\b(sair|logout|logoff|excluir|apagar|delete|remover|encerrar|cancelar|desativar|inativar)\b/i;

const semAcento = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
const VOCAB_NORMALIZADO = new Set(VOCABULARIO.map(semAcento));

/** Troca dados pessoais óbvios por marcadores. */
export function mascarar(texto: string): string {
  return texto
    .replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, "[e-mail]")
    .replace(/\d{3}\.\d{3}\.\d{3}-\d{2}/g, "[cpf]")
    .replace(/\b\d{1,2}\/\d{1,2}\/\d{2,4}\b/g, "[data]")
    .replace(/\(?\b\d{2}\)?\s?\d{4,5}-\d{4}\b/g, "[telefone]")
    .replace(/\d{5,}/g, (m) => "#".repeat(Math.min(m.length, 12)));
}

/** Parece nome de pessoa: 2 a 6 palavras com inicial maiúscula (ou conectivos), sem vocabulário escolar. */
export function pareceNome(texto: string): boolean {
  const palavras = texto.trim().split(/\s+/);
  if (palavras.length < 2 || palavras.length > 6) return false;
  if (palavras.some((p) => VOCAB_NORMALIZADO.has(semAcento(p.replace(/[^\p{L}º]/gu, ""))))) return false;
  const maiusculas = palavras.filter((p) => /^\p{Lu}/u.test(p));
  return maiusculas.length >= 2 && palavras.every((p) => /^\p{Lu}/u.test(p) || CONECTIVOS.has(p.toLowerCase()));
}

function textoSeguro(bruto: string, limite = 60): string {
  const texto = bruto.replace(/\s+/g, " ").trim();
  if (!texto) return "";
  if (pareceNome(texto)) return "[texto oculto: parece um nome]";
  const mascarado = mascarar(texto);
  return mascarado.length > limite ? `${mascarado.slice(0, limite)}…` : mascarado;
}

/** Caminho com os valores dos parâmetros ocultos (ficam só nomes e códigos curtos). */
export function mascararCaminho(caminho: string): string {
  const [base = "", consulta] = caminho.split("?", 2);
  const limpo = mascarar(base);
  if (!consulta) return limpo;
  const partes = consulta.split("&").map((par) => {
    const [nome = "", valor = ""] = par.split("=", 2);
    const decodificado = (() => {
      try {
        return decodeURIComponent(valor.replace(/\+/g, " "));
      } catch {
        return valor;
      }
    })();
    const curto = /^[A-Za-z_]{1,15}$/.test(decodificado) || /^\d{1,2}$/.test(decodificado);
    return `${nome}=${curto ? decodificado : "…"}`;
  });
  return `${limpo}?${partes.join("&")}`;
}

/** URLs de páginas citadas em JavaScript (location.href = '…', window.open('…'), Acesso('…')…). */
function urlsEmScript(codigo: string): string[] {
  const achados = codigo.matchAll(/["']([^"'\s<>]*?\.(?:asp|aspx|htm|html|php)(?:\?[^"'\s<>]*)?)["']/gi);
  return [...new Set([...achados].map((m) => m[1] ?? "").filter(Boolean))];
}

function link(texto: string, href: string | null, paginaAtual: string): LinkMapa | null {
  if (!href) return null;
  const bruto = href.trim();
  if (!bruto || bruto === "#" || /^(mailto|tel|data|about):/i.test(bruto)) return null;
  const js = /^javascript:/i.exec(bruto);
  let caminho: string | null = null;
  let destino: string;
  if (js) {
    const urls = urlsEmScript(bruto);
    if (urls.length === 1 && urls[0]) {
      try {
        caminho = resolverCaminho(urls[0], paginaAtual);
      } catch {
        caminho = null;
      }
    }
    destino = mascarar(bruto.replace(/\s+/g, " ").slice(0, 120));
  } else {
    try {
      caminho = resolverCaminho(bruto, paginaAtual);
      destino = mascararCaminho(caminho);
    } catch {
      return { texto: textoSeguro(texto), destino: "(outro site)", caminho: null };
    }
  }
  if (caminho && (PERIGOSOS.test(texto) || PERIGOSOS.test(caminho))) caminho = null; // nunca abre "Sair", "Excluir"…
  return { texto: textoSeguro(texto) || "(sem texto)", destino, caminho };
}

export function mapearPagina(pagina: PaginaSige): MapaPagina {
  const doc = documento(pagina.html);
  const frames = Array.from(doc.querySelectorAll("frame, iframe"))
    .map((f) => link(f.getAttribute("name") ?? "(frame)", f.getAttribute("src"), pagina.url))
    .filter((l): l is LinkMapa => l !== null);

  const vistos = new Set<string>();
  const links: LinkMapa[] = [];
  const adicionar = (l: LinkMapa | null) => {
    if (!l) return;
    const chave = `${l.texto}|${l.destino}`;
    if (!vistos.has(chave) && links.length < 300) {
      vistos.add(chave);
      links.push(l);
    }
  };
  for (const a of Array.from(doc.querySelectorAll("a[href], area[href]"))) {
    adicionar(link(a.textContent ?? a.getAttribute("alt") ?? "", a.getAttribute("href"), pagina.url));
  }
  for (const el of Array.from(doc.querySelectorAll("[onclick]"))) {
    for (const url of urlsEmScript(el.getAttribute("onclick") ?? "")) adicionar(link(el.textContent ?? "", url, pagina.url));
  }
  for (const script of Array.from(doc.querySelectorAll("script:not([src])"))) {
    for (const url of urlsEmScript(script.textContent ?? "")) adicionar(link("(script)", url, pagina.url));
  }

  const formularios = Array.from(doc.querySelectorAll("form")).map((f) => {
    let acao: string;
    try {
      acao = mascararCaminho(resolverCaminho(f.getAttribute("action"), pagina.url));
    } catch {
      acao = "(outro site)";
    }
    const campos = Array.from(f.querySelectorAll("input, select, textarea"))
      .map((c) => {
        const nome = c.getAttribute("name");
        if (!nome) return null;
        const tipo = c.tagName === "INPUT" ? (c.getAttribute("type") ?? "text").toLowerCase() : c.tagName.toLowerCase();
        const opcoes = c.tagName === "SELECT" ? ` (${c.querySelectorAll("option").length} opções)` : "";
        return `${mascarar(nome)}: ${tipo}${opcoes}`;
      })
      .filter((c): c is string => c !== null);
    return {
      nome: f.getAttribute("name") ?? f.getAttribute("id"),
      metodo: (f.getAttribute("method") ?? "GET").toUpperCase(),
      acao,
      campos: [...new Set(campos)],
    };
  });

  const tabelas = Array.from(doc.querySelectorAll("table"))
    .filter((t) => !t.querySelector("table")) // só tabelas "folha" (o SIGE usa tabelas para layout)
    .map((t) => {
      const linhas = Array.from(t.rows);
      const ths = Array.from(t.querySelectorAll("th")).map((th) => th.textContent ?? "");
      // Sem <th>, a 1ª linha só entra se cada célula tiver vocabulário escolar (cabeçalho).
      const primeira = Array.from(linhas[0]?.cells ?? []).map((c) => c.textContent ?? "");
      const cabecalhoBruto = ths.length
        ? ths
        : primeira.every((c) => !c.trim() || c.trim().split(/\s+/).some((p) => VOCAB_NORMALIZADO.has(semAcento(p.replace(/[^\p{L}º]/gu, "")))))
          ? primeira
          : [];
      return {
        linhas: linhas.length,
        colunas: Math.max(0, ...linhas.map((l) => l.cells.length)),
        cabecalho: cabecalhoBruto.map((c) => textoSeguro(c, 40)).filter(Boolean),
      };
    })
    .filter((t) => t.linhas > 1 && t.colunas > 1);

  return {
    url: mascararCaminho(pagina.url),
    titulo: textoSeguro(doc.title, 80) || null,
    frames,
    links,
    formularios,
    tabelas,
  };
}

/** Texto para copiar e enviar ao desenvolvedor (sem caminhos reais nem valores). */
export function mapaComoTexto(mapas: readonly MapaPagina[]): string {
  return mapas
    .map((m, i) => {
      const linhas = [`## Página ${i + 1}: ${m.url}${m.titulo ? ` — ${m.titulo}` : ""}`];
      if (m.frames.length) linhas.push("Frames:", ...m.frames.map((f) => `- ${f.texto} → ${f.destino}`));
      if (m.links.length) linhas.push("Links:", ...m.links.map((l) => `- ${l.texto} → ${l.destino}`));
      for (const f of m.formularios) {
        linhas.push(`Formulário ${f.nome ?? "(sem nome)"} ${f.metodo} → ${f.acao}`, ...f.campos.map((c) => `  - ${c}`));
      }
      for (const t of m.tabelas) {
        linhas.push(`Tabela ${t.linhas}×${t.colunas}${t.cabecalho.length ? `: ${t.cabecalho.join(" | ")}` : ""}`);
      }
      return linhas.join("\n");
    })
    .join("\n\n");
}
