// "Mapa de páginas": a estrutura de uma página do SIGE (frames, links, formulários, listas de
// escolha, botões, scripts e tabelas), sem os dados. Serve para o usuário explorar o SIGE pelo
// painel e copiar o mapa para o desenvolvedor preparar a leitura automática das turmas.
//
// Anonimização conservadora: números longos, datas, CPF, telefone e e-mail viram marcadores;
// textos que parecem nome de pessoa são ocultados, inteiros ou em parte ("MATEMÁTICA - [nome]");
// valores de parâmetros de URL também (só ficam nomes de parâmetro e códigos curtos). Valores
// digitados em campos de formulário nunca entram; das listas de escolha entram alguns exemplos.

import type { PaginaSige } from "./cliente";
import { documento, resolverCaminho } from "./paginas";

export interface LinkMapa {
  texto: string;
  destino: string; // caminho mascarado, para exibir e copiar
  caminho: string | null; // caminho real, só para abrir pelo painel (nunca copiado)
}

export interface ListaMapa {
  nome: string;
  opcoes: number;
  exemplos: string[]; // "texto = valor", anonimizados
  aoMudar: string | null; // código do onchange, anonimizado
}

export interface BotaoMapa {
  texto: string;
  acao: string; // código do onclick (ou "envia o formulário"), anonimizado
}

export interface CodigoFuncao {
  nome: string;
  codigo: string;
}

export interface MapaPagina {
  url: string;
  titulo: string | null;
  frames: LinkMapa[];
  links: LinkMapa[];
  formularios: { nome: string | null; metodo: string; acao: string; campos: string[] }[];
  listas: ListaMapa[];
  botoes: BotaoMapa[];
  scripts: { externos: string[]; lidos: number; funcoes: string[]; ajax: boolean };
  codigo: CodigoFuncao[]; // funções que montam endereços ou respondem às listas e botões, anonimizadas
  tabelas: { linhas: number; colunas: number; cabecalho: string[] }[];
}

const MAX_EXEMPLOS = 12;

// Palavras de menus e cabeçalhos escolares: textos com elas não são nomes de pessoa.
const VOCABULARIO = (
  "acadêmico academico acesso aluno alunos ano anos ata atas aula aulas avaliação avaliacao bimestre boletim cadastro calendário " +
  "calendario classe código codigo conselho consulta consultar curso data declaração declaracao diário diario disciplina disciplinas " +
  "documento documentos emitir enturmação enturmacao escola escolar etapa falta faltas final frequência frequencia gestão gestao " +
  "histórico historico horário horario imprimir início inicio lançamento lancamento lançar lancar listar mapa matrícula matricula " +
  "média media menu módulo modulo nome nota notas nº período periodo pesquisar professor professores quadro recuperação recuperacao " +
  "relatório relatorio relatórios relatorios rendimento resultado sair secretaria semestre senha série serie situação situacao sistema " +
  "total transferência transferencia trimestre turma turmas turno usuário usuario voltar ajuda alterar trocar selecionar selecione " +
  "estado município municipio regular técnico tecnico ensino médio fundamental integral manhã tarde noite " +
  // relatórios e filtros do Acadêmico
  "oferta ofertas material escrituração escrituracao letivo componente componentes curricular curriculares exportar gerar pdf xls " +
  "excel planilha selecione todas todos opção opcao filtro buscar visualizar lista listas listagem resumo geral individual " +
  "consolidado ficha parecer pauta registro registros carga horária horaria dependência dependencia progressão progressao parcial " +
  "regente coordenador coordenação coordenacao diretor professora estudante estudantes séries series seriado anual sala salas " +
  "unidade unidades escolas estadual municipal rede módulos modulos principal página pagina inicial conceito conceitos resultados " +
  "finais lote " +
  // componentes curriculares (para "LÍNGUA PORTUGUESA" não parecer nome de pessoa)
  "língua lingua portuguesa inglesa inglês ingles espanhol espanhola matemática matematica física fisica química quimica biologia " +
  "história geografia filosofia sociologia arte artes educação educacao ciências ciencias redação redacao literatura projeto vida " +
  "formação formacao cidadania estudo estudos orientado núcleo nucleo trabalho pesquisa eletiva eletivas itinerário itinerario " +
  "aprofundamento lógica logica programação programacao informática informatica laboratório laboratorio práticas praticas tecnologia"
).split(" ");
const CONECTIVOS = new Set(["de", "da", "do", "das", "dos", "e"]);
// Artigos e preposições que não fazem parte de nomes de pessoa ("ENTURMAÇÃO EM LOTE").
const NEUTRAS = new Set("a o as os um uma em no na nos nas por para com sem ao aos à às ou se".split(" "));
const PERIGOSOS = /\b(sair|logout|logoff|excluir|apagar|delete|remover|encerrar|cancelar|desativar|inativar)\b/i;

const semAcento = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
const VOCAB_NORMALIZADO = new Set(VOCABULARIO.map(semAcento));
const ehVocabulario = (palavra: string) => VOCAB_NORMALIZADO.has(semAcento(palavra.replace(/[^\p{L}º]/gu, "")));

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

/**
 * Oculta trechos que parecem nome de pessoa dentro de um texto maior: 2 ou mais palavras
 * seguidas com inicial maiúscula (ligadas ou não por "de", "da"…), fora do vocabulário escolar.
 * "MATEMÁTICA - JOSÉ DA SILVA" → "MATEMÁTICA - [nome]"; "1º ANO A - MANHÃ" fica como está.
 */
export function ocultarNomes(texto: string): string {
  const partes = texto.split(/(\s+)/);
  const saida: string[] = [];
  let trecho: string[] = []; // palavras (e espaços) do possível nome em andamento
  let maiusculas = 0;
  const fechar = () => {
    // Conectivos no fim do trecho não fazem parte do nome.
    const pendentes: string[] = [];
    while (trecho.length && (/^\s+$/.test(trecho.at(-1) ?? "") || CONECTIVOS.has((trecho.at(-1) ?? "").toLowerCase()))) {
      pendentes.unshift(trecho.pop() ?? "");
    }
    if (maiusculas >= 2) saida.push("[nome]");
    else saida.push(...trecho);
    saida.push(...pendentes);
    trecho = [];
    maiusculas = 0;
  };
  for (const parte of partes) {
    if (/^\s+$/.test(parte) || parte === "") {
      if (trecho.length) trecho.push(parte);
      else saida.push(parte);
      continue;
    }
    if (CONECTIVOS.has(parte.toLowerCase())) {
      // "de", "DA"…: liga partes de um nome, mas sozinho não conta como nome.
      if (trecho.length) trecho.push(parte);
      else saida.push(parte);
      continue;
    }
    const letras = parte.replace(/[^\p{L}]/gu, "");
    const nomeProprio =
      /^\p{Lu}\p{L}+[.,;:]?$/u.test(parte) && letras.length >= 2 && !ehVocabulario(parte) && !NEUTRAS.has(letras.toLowerCase());
    if (nomeProprio) {
      trecho.push(parte);
      maiusculas++;
    } else {
      if (trecho.length) fechar();
      saida.push(parte);
    }
  }
  if (trecho.length) fechar();
  return saida.join("");
}

export function textoSeguro(bruto: string, limite = 60): string {
  const texto = bruto.replace(/\s+/g, " ").trim();
  if (!texto) return "";
  if (pareceNome(texto)) return "[texto oculto: parece um nome]";
  const mascarado = mascarar(ocultarNomes(texto));
  return mascarado.length > limite ? `${mascarado.slice(0, limite)}…` : mascarado;
}

/** Código JavaScript curto (onclick, onchange) com textos entre aspas e números anonimizados. */
function codigoSeguro(bruto: string, limite = 160): string {
  const codigo = bruto
    .replace(/\s+/g, " ")
    .trim()
    .replace(/(["'])((?:(?!\1).){0,200})\1/g, (_, aspa: string, conteudo: string) => `${aspa}${ocultarNomes(conteudo)}${aspa}`);
  const mascarado = mascarar(codigo);
  return mascarado.length > limite ? `${mascarado.slice(0, limite)}…` : mascarado;
}

/** Valor curto que é só um código ("xls", "pdf", "A", "3"): pode aparecer no mapa. */
const codigoCurto = (valor: string) => /^[A-Za-z_]{1,15}$/.test(valor) || /^\d{1,2}$/.test(valor);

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
    return `${nome}=${codigoCurto(decodificado) ? decodificado : "…"}`;
  });
  return `${limpo}?${partes.join("&")}`;
}

// ------------------------------------------------------------------ código das funções
const MAX_CODIGO_FUNCAO = 6000;
const MAX_CODIGO_TOTAL = 24000;
// Funções que montam endereços, enviam formulários ou fazem AJAX: é nelas que estão os parâmetros.
const RELEVANTE = /\.(?:asp|aspx)\b|\.submit\s*\(|\.action\b|XMLHttpRequest|ActiveXObject|\$\.(?:ajax|get|post|getJSON)\b|\.load\s*\(|window\.open|location/i;
const NAO_FUNCOES = new Set(["javascript", "function", "if", "for", "while", "switch", "return", "typeof", "new", "catch", "with"]);

/** Posição depois da string que começa em `i` (aspas simples, duplas ou crase). */
function fimDaString(codigo: string, i: number): number {
  const aspa = codigo[i];
  let j = i + 1;
  while (j < codigo.length && codigo[j] !== aspa) {
    if (codigo[j] === "\\") j++;
    else if (codigo[j] === "\n" && aspa !== "`") break;
    j++;
  }
  return j + 1;
}

/** Código sem comentários, respeitando as strings: comentários podem ter o nome de quem escreveu. */
export function semComentarios(codigo: string): string {
  let saida = "";
  let i = 0;
  while (i < codigo.length) {
    const c = codigo[i];
    if (c === '"' || c === "'" || c === "`") {
      const fim = fimDaString(codigo, i);
      saida += codigo.slice(i, fim);
      i = fim;
    } else if (c === "/" && codigo[i + 1] === "/") {
      while (i < codigo.length && codigo[i] !== "\n") i++;
    } else if (c === "/" && codigo[i + 1] === "*") {
      const fim = codigo.indexOf("*/", i + 2);
      i = fim < 0 ? codigo.length : fim + 2;
      saida += " ";
    } else {
      saida += c;
      i++;
    }
  }
  return saida;
}

/** Posição da chave que fecha a que abre em `abre` (ignora chaves dentro de strings). */
function chaveQueFecha(codigo: string, abre: number): number {
  let nivel = 0;
  let i = abre;
  while (i < codigo.length) {
    const c = codigo[i];
    if (c === '"' || c === "'" || c === "`") {
      i = fimDaString(codigo, i);
      continue;
    }
    if (c === "{") nivel++;
    else if (c === "}" && --nivel === 0) return i;
    i++;
  }
  return codigo.length - 1;
}

/** Funções declaradas no código (`function nome(…) { … }`), sem comentários. */
export function funcoesDoCodigo(codigo: string): Map<string, string> {
  const limpo = semComentarios(codigo);
  const funcoes = new Map<string, string>();
  for (const m of limpo.matchAll(/function\s+([A-Za-z_$][\w$]*)\s*\([^)]*\)\s*\{/g)) {
    const nome = m[1] ?? "";
    if (funcoes.has(nome)) continue;
    const inicio = m.index ?? 0;
    funcoes.set(nome, limpo.slice(inicio, chaveQueFecha(limpo, inicio + m[0].length - 1) + 1));
  }
  return funcoes;
}

/** Nomes de funções chamadas num trecho de código ("carregaTurma(this.value); handleOferta(this)"). */
function chamadas(codigo: string): string[] {
  return [...codigo.matchAll(/([A-Za-z_$][\w$]*)\s*\(/g)].map((m) => m[1] ?? "").filter((n) => n && !NAO_FUNCOES.has(n));
}

/** Código anonimizado: nomes entre aspas e no texto viram [nome]; CPF, datas e números longos são mascarados. */
export function codigoAnonimo(bruto: string, limite = MAX_CODIGO_FUNCAO): string {
  const texto = mascarar(ocultarNomes(codigoSeguro(bruto, Number.POSITIVE_INFINITY)));
  return texto.length > limite ? `${texto.slice(0, limite)}…` : texto;
}

/**
 * Código das funções que interessam para automatizar a página: as chamadas pelas listas, botões e
 * links (de qualquer script) e as do próprio HTML que montam endereços ou fazem AJAX.
 */
function codigoRelevante(daPagina: readonly string[], deArquivos: readonly string[], gatilhos: readonly string[]): CodigoFuncao[] {
  const proprias = funcoesDoCodigo(daPagina.join("\n"));
  const externas = funcoesDoCodigo(deArquivos.join("\n"));
  const nomes = [...new Set(gatilhos.flatMap(chamadas))].filter((n) => proprias.has(n) || externas.has(n));
  for (const [nome, codigo] of proprias) if (RELEVANTE.test(codigo)) nomes.push(nome);
  const resultado: CodigoFuncao[] = [];
  let total = 0;
  for (const nome of new Set(nomes)) {
    const codigo = codigoAnonimo(proprias.get(nome) ?? externas.get(nome) ?? "");
    if (!codigo || total + codigo.length > MAX_CODIGO_TOTAL) continue;
    total += codigo.length;
    resultado.push({ nome, codigo });
  }
  return resultado;
}

/** Arquivo .js (o mapa lê os endereços que ele cita). */
export function ehScript(caminho: string): boolean {
  return /\.js$/i.test(caminho.split("?", 1)[0] ?? "");
}

// Bibliotecas conhecidas: não citam páginas do SIGE e só custariam requisições.
const BIBLIOTECAS = /jquery|bootstrap|popper|moment|select2|datatables|fontawesome|highcharts|chart|tinymce|ckeditor|swfobject/i;
const MAX_SCRIPTS = 6;

/** Scripts externos do próprio SIGE usados pela página: caminhos reais, só para buscá-los. */
export function scriptsDaPagina(pagina: PaginaSige): string[] {
  if (ehScript(pagina.url)) return [];
  const caminhos = Array.from(documento(pagina.html).querySelectorAll("script[src]")).flatMap((s) => {
    try {
      const caminho = resolverCaminho(s.getAttribute("src"), pagina.url);
      return ehScript(caminho) && !BIBLIOTECAS.test(caminho) && !PERIGOSOS.test(caminho) ? [caminho] : [];
    } catch {
      return [];
    }
  });
  return [...new Set(caminhos)].slice(0, MAX_SCRIPTS);
}

function funcoesEm(codigos: readonly string[]): string[] {
  return [...new Set(codigos.flatMap((c) => [...c.matchAll(/function\s+([A-Za-z_$][\w$]*)/g)].map((m) => m[1] ?? "")))].slice(0, 60);
}

function usaAjax(codigos: readonly string[]): boolean {
  return codigos.some((c) => /XMLHttpRequest|ActiveXObject|\$\.(?:ajax|get|post|getJSON)\b|\.load\s*\(|\bfetch\s*\(/.test(c));
}

function nomeArquivo(caminho: string): string {
  return mascarar(caminho.split("?", 1)[0]?.split("/").at(-1) ?? "");
}

/** Mapa de um arquivo .js aberto sozinho: só os endereços e as funções. */
function mapearScript(pagina: PaginaSige): MapaPagina {
  const links = urlsEmScript(pagina.html)
    .map((u) => link("(script)", u, pagina.url))
    .filter((l): l is LinkMapa => l !== null)
    .slice(0, 300);
  return {
    url: mascararCaminho(pagina.url),
    titulo: null,
    frames: [],
    links,
    formularios: [],
    listas: [],
    botoes: [],
    scripts: { externos: [], lidos: 0, funcoes: funcoesEm([pagina.html]), ajax: usaAjax([pagina.html]) },
    codigo: codigoRelevante([pagina.html], [], []),
    tabelas: [],
  };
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
  if (ehScript(pagina.url)) return mapearScript(pagina);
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
    const texto = el.textContent?.trim() || el.getAttribute("value") || el.getAttribute("alt") || el.getAttribute("title") || "";
    for (const url of urlsEmScript(el.getAttribute("onclick") ?? "")) adicionar(link(texto, url, pagina.url));
  }
  for (const el of Array.from(doc.querySelectorAll("[onchange]"))) {
    for (const url of urlsEmScript(el.getAttribute("onchange") ?? "")) adicionar(link(`(ao mudar ${el.getAttribute("name") ?? "lista"})`, url, pagina.url));
  }
  const scriptsInline = Array.from(doc.querySelectorAll("script:not([src])")).map((s) => s.textContent ?? "");
  for (const codigo of scriptsInline) {
    for (const url of urlsEmScript(codigo)) adicionar(link("(script)", url, pagina.url));
  }
  // Endereços citados nos arquivos .js valem a partir da página que os carrega.
  const arquivos = pagina.scripts ?? [];
  for (const arquivo of arquivos) {
    for (const url of urlsEmScript(arquivo.codigo)) adicionar(link(`(arquivo ${nomeArquivo(arquivo.url)})`, url, pagina.url));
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
        // Códigos curtos de campos ocultos e de opções ("acao=xls", formato PDF ou XLS) ajudam a entender o formulário.
        const valor = /^(hidden|radio|checkbox)$/.test(tipo) ? (c.getAttribute("value") ?? "") : "";
        return `${mascarar(nome)}: ${tipo}${opcoes}${valor && codigoCurto(valor) ? ` = ${valor}` : ""}`;
      })
      .filter((c): c is string => c !== null);
    return {
      nome: f.getAttribute("name") ?? f.getAttribute("id"),
      metodo: (f.getAttribute("method") ?? "GET").toUpperCase(),
      acao,
      campos: [...new Set(campos)],
    };
  });

  const listas: ListaMapa[] = Array.from(doc.querySelectorAll("select"))
    .slice(0, 30)
    .map((s) => {
      const opcoes = Array.from(s.querySelectorAll("option"));
      const exemplos = opcoes.slice(0, MAX_EXEMPLOS).map((o) => {
        const texto = textoSeguro(o.textContent ?? "", 50) || "(vazio)";
        const valor = o.getAttribute("value");
        return valor === null ? texto : `${texto} = ${mascarar(valor).slice(0, 30) || "(vazio)"}`;
      });
      if (opcoes.length > MAX_EXEMPLOS) exemplos.push(`… e mais ${opcoes.length - MAX_EXEMPLOS}`);
      const aoMudar = s.getAttribute("onchange");
      return {
        nome: mascarar(s.getAttribute("name") ?? s.getAttribute("id") ?? "(sem nome)"),
        opcoes: opcoes.length,
        exemplos,
        aoMudar: aoMudar ? codigoSeguro(aoMudar) : null,
      };
    });

  const botoes: BotaoMapa[] = Array.from(
    doc.querySelectorAll("button, input[type='button' i], input[type='submit' i], input[type='image' i], input[type='reset' i], [onclick]"),
  )
    .filter((b) => b.tagName !== "A" || !b.getAttribute("href") || /^javascript:|^#/i.test(b.getAttribute("href") ?? ""))
    .slice(0, 40)
    .map((b) => {
      const texto = textoSeguro(b.textContent?.trim() || b.getAttribute("value") || b.getAttribute("alt") || b.getAttribute("title") || b.getAttribute("src") || "", 40);
      const clique = b.getAttribute("onclick") ?? (/^javascript:/i.test(b.getAttribute("href") ?? "") ? b.getAttribute("href") : null);
      const envia = /^(submit|image)$/i.test(b.getAttribute("type") ?? (b.tagName === "BUTTON" ? "submit" : ""));
      return { texto: texto || "(sem texto)", acao: clique ? codigoSeguro(clique) : envia ? "envia o formulário" : "(sem ação)" };
    });

  const codigos = [...scriptsInline, ...arquivos.map((a) => a.codigo)];
  const scripts = {
    lidos: arquivos.length,
    externos: Array.from(doc.querySelectorAll("script[src]"))
      .map((s) => {
        try {
          return mascararCaminho(resolverCaminho(s.getAttribute("src"), pagina.url));
        } catch {
          return "(outro site)";
        }
      })
      .slice(0, 20),
    funcoes: funcoesEm(codigos),
    ajax: usaAjax(codigos),
  };
  const gatilhos = Array.from(doc.querySelectorAll("[onchange], [onclick], [onload], [onsubmit], [onblur], a[href]")).flatMap((el) =>
    ["onchange", "onclick", "onload", "onsubmit", "onblur", "href"]
      .map((atributo) => el.getAttribute(atributo) ?? "")
      .filter((v, i) => v && (i < 5 || /^javascript:/i.test(v))),
  );
  const codigo = codigoRelevante(scriptsInline, arquivos.map((a) => a.codigo), gatilhos);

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
    listas,
    botoes,
    scripts,
    codigo,
    tabelas,
  };
}

/**
 * Endereço digitado pelo usuário → caminho no SIGE ("/Academico/…"). Aceita o endereço completo
 * (https://sige.seduc.ce.gov.br/…) ou só o caminho. Recusa outros sites e páginas perigosas.
 */
export function caminhoDigitado(texto: string): string {
  const bruto = texto.trim();
  if (!bruto) throw new Error("Digite o endereço da página do SIGE.");
  let url: URL;
  try {
    url = /^https?:\/\//i.test(bruto) ? new URL(bruto) : new URL(bruto.startsWith("/") ? bruto : `/${bruto}`, "https://sige.seduc.ce.gov.br");
  } catch {
    throw new Error("Endereço inválido.");
  }
  if (url.hostname !== "sige.seduc.ce.gov.br") throw new Error("Só dá para abrir páginas do SIGE (sige.seduc.ce.gov.br).");
  if (url.username || url.password || url.hash) throw new Error("Endereço inválido.");
  const caminho = url.pathname + url.search;
  if (PERIGOSOS.test(caminho)) throw new Error("Por segurança, o painel não abre páginas como “Sair” ou “Excluir”.");
  return caminho;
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
      for (const l of m.listas) {
        linhas.push(`Lista ${l.nome} (${l.opcoes} opções)${l.aoMudar ? ` · ao mudar: ${l.aoMudar}` : ""}`, ...l.exemplos.map((e) => `  - ${e}`));
      }
      if (m.botoes.length) linhas.push("Botões:", ...m.botoes.map((b) => `- ${b.texto} → ${b.acao}`));
      if (m.scripts.externos.length || m.scripts.funcoes.length || m.scripts.ajax) {
        linhas.push(
          `Scripts:${m.scripts.ajax ? " (usa AJAX)" : ""}`,
          ...m.scripts.externos.map((s) => `- arquivo ${s}`),
          ...(m.scripts.lidos ? [`- ${m.scripts.lidos === 1 ? "1 arquivo lido" : `${m.scripts.lidos} arquivos lidos`} (endereços em Links)`] : []),
          ...(m.scripts.funcoes.length ? [`- funções: ${m.scripts.funcoes.join(", ")}`] : []),
        );
      }
      for (const t of m.tabelas) {
        linhas.push(`Tabela ${t.linhas}×${t.colunas}${t.cabecalho.length ? `: ${t.cabecalho.join(" | ")}` : ""}`);
      }
      if (m.codigo.length) {
        linhas.push("Código das funções (sem comentários, anonimizado):", ...m.codigo.map((c) => `### ${c.nome}\n${c.codigo}`));
      }
      return linhas.join("\n");
    })
    .join("\n\n");
}
