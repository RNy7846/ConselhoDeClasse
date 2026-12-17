// Leitura da tela "Mapa de Notas" do SIGE (Acadêmico > Relatórios > Mapa de Notas).
//
// A tela preenche as listas carregando scripts sob demanda: cada pesquisa (ofertas, períodos,
// turmas, disciplinas) devolve um JavaScript que monta as opções com `new Option(texto, valor)` e às
// vezes preenche campos ocultos. O painel nunca executa esse código: só lê opções e valores.

import { ErroSige, type PaginaSige, type PedidoSige } from "./cliente";
import { codigoAnonimo, mapearPagina, mascarar, mascararCaminho, textoSeguro } from "./mapa";
import { documento, ehTelaLogin } from "./paginas";

export const PASTA_MAPA_NOTAS = "/Academico/Relatorios/MapaDeNotas";
export const CAMINHO_MAPA_NOTAS = `${PASTA_MAPA_NOTAS}/mapa_notas.asp?Inc_Alt=P`;

/** O que o leitor precisa do cliente do SIGE (facilita os testes). */
export interface Pedinte {
  pedir(pedido: PedidoSige): Promise<PaginaSige>;
}

export interface Opcao {
  valor: string;
  texto: string;
}

export interface RespostaPesquisa {
  caminho: string;
  status: number;
  opcoes: Opcao[];
  campos: Record<string, string>; // campos que a resposta preenche (ex.: cd_CursoTpMapa)
  bruto: string;
}

export interface ContextoMapaNotas {
  escola: string; // código da escola usado nas pesquisas
  ano: string; // ano letivo atual
  unidadeTrabalho: string;
  crede: string;
  municipio: string;
}

// ------------------------------------------------------------------ leitura das respostas
function desescapar(texto: string): string {
  const js = texto.replace(/\\(u[0-9a-fA-F]{4}|x[0-9a-fA-F]{2}|.)/g, (_, c: string) => {
    if (c[0] === "u" || c[0] === "x") return String.fromCharCode(parseInt(c.slice(1), 16));
    return c === "n" || c === "t" || c === "r" ? " " : c;
  });
  return js.includes("&") ? (documento(`<p>${js.replace(/</g, "&lt;")}</p>`).body.textContent ?? js) : js;
}

/** String JavaScript entre aspas; `grupo` é o número do grupo da aspa na expressão final. */
const string = (grupo: number) => "(['\"])((?:\\\\.|(?!\\" + grupo + ").)*)\\" + grupo;
const NEW_OPTION = new RegExp(String.raw`new\s+Option\s*\(\s*${string(1)}\s*,\s*(?:(['"])((?:\\.|(?!\3).)*)\3|([\w.-]+))`, "g");

/** Opções de uma resposta: `new Option('texto', 'valor')` ou, se vier HTML, `<option value>`. Sem as vazias. */
export function opcoesDaResposta(codigo: string): Opcao[] {
  const opcoes: Opcao[] = [];
  for (const m of codigo.matchAll(NEW_OPTION)) {
    const valor = desescapar(m[4] ?? m[5] ?? "").trim();
    if (valor) opcoes.push({ valor, texto: desescapar(m[2] ?? "").replace(/\s+/g, " ").trim() });
  }
  if (!opcoes.length && /<option/i.test(codigo)) {
    for (const op of Array.from(documento(`<select>${codigo}</select>`).querySelectorAll("option"))) {
      const valor = op.getAttribute("value")?.trim() ?? "";
      if (valor) opcoes.push({ valor, texto: (op.textContent ?? "").replace(/\s+/g, " ").trim() });
    }
  }
  return opcoes;
}

const CAMPO_POR_ID = new RegExp(String.raw`getElementById\(\s*['"]([\w-]+)['"]\s*\)\.value\s*=\s*(?:${string(2)}|(-?[\d.]+))`, "g");
const CAMPO_DO_FORM = new RegExp(String.raw`\.([A-Za-z_]\w*)\.value\s*=\s*(?:${string(2)}|(-?[\d.]+))`, "g");

/** Campos que a resposta preenche (`getElementById('x').value = '…'` ou `form.x.value = …`). */
export function camposDaResposta(codigo: string): Record<string, string> {
  const campos: Record<string, string> = {};
  for (const m of codigo.matchAll(CAMPO_DO_FORM)) if (m[1]) campos[m[1]] = desescapar(m[3] ?? m[4] ?? "");
  for (const m of codigo.matchAll(CAMPO_POR_ID)) if (m[1]) campos[m[1]] = desescapar(m[3] ?? m[4] ?? "");
  return campos;
}

/** Valor de um campo sem diferenciar maiúsculas ("cd_CursoTpMapa" ou "cd_cursotpmapa"). */
export function valorCampo(campos: Readonly<Record<string, string>>, nome: string): string {
  const chave = Object.keys(campos).find((k) => k.toLowerCase() === nome.toLowerCase());
  return chave ? (campos[chave] ?? "") : "";
}

/** Escola, ano letivo e códigos de apoio que a própria tela traz (a função onLoad chama carrega(escola, ano)). */
export function lerContexto(pagina: PaginaSige): ContextoMapaNotas | null {
  const doc = documento(pagina.html);
  const campo = (nome: string) =>
    (doc.querySelector(`[name="${nome}" i]`) ?? doc.getElementById(nome))?.getAttribute("value")?.trim() ?? "";
  const carga = /\bcarrega\s*\(\s*['"]?(\d{3,})['"]?\s*,\s*['"]?(\d{4})['"]?\s*\)/.exec(pagina.html);
  const anoMarcado = doc.querySelector('select[name="nr_AnoLetivo" i] option[selected]')?.getAttribute("value")?.trim() ?? "";
  const escola = carga?.[1] ?? campo("num_escOrigem");
  const ano = carga?.[2] ?? anoMarcado;
  if (!/^\d+$/.test(escola) || !/^\d{4}$/.test(ano)) return null;
  return {
    escola,
    ano,
    unidadeTrabalho: campo("cd_Unidade_Trabalho_Origem") || campo("hdn_Unidade_Trabalho"),
    crede: campo("cd_crede"),
    municipio: campo("cd_municipio"),
  };
}

// ------------------------------------------------------------------ endereços das pesquisas
// Os mesmos que a tela monta (funções pesquisaOfertaItens, pesquisaPeriodo, pesquisaTurmas e carregaDisciplinas).
const q = (valor: string) => encodeURIComponent(valor).replace(/'/g, "%27");

export const caminhoOfertas = (c: ContextoMapaNotas) =>
  `${PASTA_MAPA_NOTAS}/pesquisaOfertaItens.asp?cd_Escola=${q(c.escola)}&ci_OfertaItem=&nr_anoletivo=${q(c.ano)}`;
export const caminhoPeriodos = (c: ContextoMapaNotas) =>
  `${PASTA_MAPA_NOTAS}/PesquisaPeriodos.asp?cd_Escola=${q(c.escola)}&cd_periodo=&nr_anoletivo=${q(c.ano)}`;
export const caminhoTurmas = (oferta: string) => `${PASTA_MAPA_NOTAS}/PesquisaTurmas.asp?ci_OfertaItem=${q(oferta)}&cd_turma=&nr_Semestre=`;
export const caminhoDisciplinas = (c: ContextoMapaNotas, turma: string, periodo: string, cursoTpMapa: string) =>
  `${PASTA_MAPA_NOTAS}/PesquisaDisciplinas.asp?cd_turma=${q(turma)}&cd_cursotpmapa=${q(cursoTpMapa)}&cd_disciplina=` +
  `&nr_anoletivo=${q(c.ano)}&cd_unidade_trabalho=${q(c.unidadeTrabalho)}&cd_periodo=${q(periodo)}`;

/**
 * Relatório do botão Buscar (função GerarRelatorios da tela): períodos 1 a 5 usam o mapa de notas;
 * 0 (média anual) e 6 (média final), o de médias. Sem disciplina, vêm todas as da turma.
 */
export function caminhoRelatorio(
  c: ContextoMapaNotas,
  r: { turma: string; periodo: string; semestre?: string; disciplina?: string; formato?: string },
): string {
  const periodo = r.periodo.trim();
  const anual = periodo === "0" || periodo === "6";
  if (!anual && !/^[1-5]$/.test(periodo)) throw new Error(`A tela Mapa de Notas não gera relatório para o período ${periodo}.`);
  const relatorio = anual ? "reports.MapaNotasMediaAnualReport" : "reports.MapaNotasReport";
  return (
    `/Academico/relatorio.asp?formato=${q(r.formato ?? "xls")}&report=${relatorio}&cd_turma=${q(r.turma)}&tp_escola=E` +
    `&nr_ano_letivo=${q(c.ano)}&cd_periodo=${q(periodo)}&nr_semestre=${q(r.semestre || "0")}&cd_Crede=${q(c.crede)}` +
    `&cd_municipio=${q(c.municipio)}&cd_Unidade_Trabalho_origem=${q(c.unidadeTrabalho)}` +
    (r.disciplina ? `&cd_disciplina=${q(r.disciplina)}` : "") +
    (anual ? `&tipo=${periodo === "0" ? 1 : 2}` : "")
  );
}

// ------------------------------------------------------------------ formato do relatório
export type FormatoArquivo = "excel-binario" | "excel-xlsx" | "planilha-xml" | "html" | "pdf" | "texto" | "vazio" | "desconhecido";

export const ROTULO_FORMATO: Record<FormatoArquivo, string> = {
  "excel-binario": "planilha do Excel 97-2003 (binária)",
  "excel-xlsx": "planilha .xlsx (zip)",
  "planilha-xml": "planilha XML do Excel 2003",
  html: "página HTML",
  pdf: "PDF",
  texto: "texto simples",
  vazio: "resposta vazia",
  desconhecido: "formato desconhecido",
};

/** Formato pelo começo do arquivo (assinatura), sem confiar no tipo informado pelo servidor. */
export function formatoDoArquivo(bytes: Uint8Array): FormatoArquivo {
  const inicio = bytes.subarray(0, 512);
  if (!bytes.length || inicio.every((b) => b === 32 || b === 9 || b === 10 || b === 13)) return "vazio";
  const comeca = (...assinatura: number[]) => assinatura.every((b, i) => bytes[i] === b);
  if (comeca(0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1)) return "excel-binario";
  if (comeca(0x50, 0x4b, 0x03, 0x04)) return "excel-xlsx";
  if (comeca(0x25, 0x50, 0x44, 0x46)) return "pdf";
  const texto = new TextDecoder("windows-1252").decode(inicio).replace(/^\uFEFF/, "").trimStart().toLowerCase();
  if (texto.startsWith("<")) {
    return /urn:schemas-microsoft-com:office:spreadsheet/.test(new TextDecoder("windows-1252").decode(bytes.subarray(0, 4096)))
      ? "planilha-xml"
      : "html";
  }
  return inicio.every((b) => b === 9 || b === 10 || b === 13 || b >= 32) ? "texto" : "desconhecido";
}

/** Nomes das partes de um arquivo OLE2 ("Workbook" no Excel 97-2003, "Book" no Excel 95). Lê só o 1º setor do diretório. */
export function partesOle(bytes: Uint8Array): string[] {
  if (formatoDoArquivo(bytes) !== "excel-binario" || bytes.length < 1024) return [];
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const setor = 2 ** v.getUint16(30, true);
  if (setor !== 512 && setor !== 4096) return [];
  const inicio = 512 + v.getUint32(48, true) * setor;
  const nomes: string[] = [];
  for (let e = inicio; e + 128 <= Math.min(bytes.length, inicio + setor); e += 128) {
    const tamanho = v.getUint16(e + 64, true);
    if (tamanho < 4 || tamanho > 64) continue;
    let nome = "";
    for (let i = 0; i < tamanho / 2 - 1; i++) nome += String.fromCharCode(v.getUint16(e + i * 2, true));
    nomes.push(nome.replace(/[^\x20-\x7e]/g, "?"));
  }
  return nomes;
}

/** Célula mostrada só pelo formato: números viram 9 ("7,5" → "9,9"); textos que parecem nomes ficam ocultos. */
export function formaDaCelula(texto: string): string {
  const t = texto.replace(/\s+/g, " ").trim();
  if (!t) return "·";
  if (/^[-+]?[\d.,]+%?$/.test(t)) return t.replace(/\d/g, "9");
  return textoSeguro(t, 30) || "·";
}

const MAX_TABELAS_FORMA = 4;
const MAX_LINHAS_FORMA = 8;

function textoXml(trecho: string): string {
  const entidades: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
  return trecho
    .replace(/<[^>]*>/g, "")
    .replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (todo, e: string) =>
      e[0] === "#" ? String.fromCodePoint(e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : Number(e.slice(1))) : (entidades[e.toLowerCase()] ?? todo),
    );
}

/** Planilha XML do Excel 2003 (<Worksheet><Table><Row><Cell><Data>), lida como texto: o leitor de HTML desmontaria o <Table>. */
function gradesDaPlanilhaXml(xml: string): string[][][] {
  const tag = (nome: string) => new RegExp(`<(?:ss:)?${nome}\\b[^>]*?(?:/>|>([\\s\\S]*?)</(?:ss:)?${nome}>)`, "gi");
  return [...xml.matchAll(tag("Worksheet"))].map((p) =>
    [...(p[1] ?? "").matchAll(tag("Row"))].map((r) => [...(r[1] ?? "").matchAll(tag("Cell"))].map((c) => textoXml(c[1] ?? ""))),
  );
}

function gradesDoHtml(html: string): string[][][] {
  return Array.from(documento(html).querySelectorAll("table"))
    .filter((t) => !t.querySelector("table"))
    .map((t) => Array.from(t.querySelectorAll("tr")).map((tr) => Array.from(tr.querySelectorAll("th, td")).map((c) => c.textContent ?? "")));
}

/** Primeiras linhas de cada tabela (HTML ou planilha XML), pelo formato das células. */
export function formaDasTabelas(texto: string): string[] {
  const grades = /urn:schemas-microsoft-com:office:spreadsheet/.test(texto.slice(0, 4096)) ? gradesDaPlanilhaXml(texto) : gradesDoHtml(texto);
  const linhas: string[] = [];
  grades
    .filter((g) => g.length > 1)
    .slice(0, MAX_TABELAS_FORMA)
    .forEach((grade, i) => {
      linhas.push(`tabela ${i + 1}: ${grade.length} linhas × ${Math.max(0, ...grade.map((l) => l.length))} colunas`);
      for (const linha of grade.slice(0, MAX_LINHAS_FORMA)) linhas.push(`  | ${linha.map(formaDaCelula).join(" | ")} |`);
    });
  return linhas;
}

/** Descrição anonimizada de um arquivo de relatório: formato, tamanho e estrutura. */
export function descreverArquivo(pagina: PaginaSige, bytes: Uint8Array): string[] {
  const formato = formatoDoArquivo(bytes);
  const linhas = [`formato: ${ROTULO_FORMATO[formato]} · ${(bytes.length / 1024).toFixed(1).replace(".", ",")} KB · endereço final ${mascararCaminho(pagina.url)}`];
  if (formato === "excel-binario") linhas.push(`partes do arquivo: ${partesOle(bytes).join(", ") || "(não li)"}`);
  if (formato === "desconhecido") linhas.push(`primeiros bytes: ${Array.from(bytes.subarray(0, 8), (b) => b.toString(16).padStart(2, "0")).join(" ")}`);
  if (formato === "html" || formato === "planilha-xml") {
    const mapa = mapearPagina({ ...pagina, scripts: [] });
    if (mapa.titulo) linhas.push(`título: ${mapa.titulo}`);
    for (const l of mapa.links.slice(0, 8)) linhas.push(`link: ${l.texto} → ${l.destino}`);
    linhas.push(...formaDasTabelas(pagina.html));
  }
  if (formato === "texto") {
    for (const linha of pagina.html.split(/\r?\n/).slice(0, MAX_LINHAS_FORMA)) linhas.push(`  | ${linha.split(/[;\t,]/).map(formaDaCelula).join(" | ")} |`);
  }
  return linhas;
}

export async function pesquisar(cliente: Pedinte, caminho: string): Promise<RespostaPesquisa> {
  const pagina = await cliente.pedir({ metodo: "GET", caminho, referencia: CAMINHO_MAPA_NOTAS });
  if (ehTelaLogin(pagina.html)) throw new ErroSige("sessao_expirada", "A sessão do SIGE expirou. Entre de novo para continuar.");
  return { caminho, status: pagina.status, opcoes: opcoesDaResposta(pagina.html), campos: camposDaResposta(pagina.html), bruto: pagina.html };
}

// ------------------------------------------------------------------ teste da leitura
export interface PassoTeste {
  titulo: string;
  caminho: string | null;
  status: number | null;
  opcoes: Opcao[];
  campos: Record<string, string>;
  bruto: string; // resposta original: fica só na memória; para mostrar ou copiar, passa por codigoAnonimo
  detalhes: string[]; // linhas já anonimizadas (formato do relatório)
  erro: string | null;
}

/**
 * Percorre a tela como um usuário faria, só até a primeira turma: escola e ano → ofertas e períodos →
 * turmas da 1ª oferta → disciplinas da 1ª turma no 1º período. Mostra o formato de cada resposta.
 */
export async function testarLeitura(cliente: Pedinte, pagina: PaginaSige, aoAvancar?: (passos: PassoTeste[]) => void): Promise<PassoTeste[]> {
  const passos: PassoTeste[] = [];
  const registrar = (passo: PassoTeste) => {
    passos.push(passo);
    aoAvancar?.([...passos]);
  };
  const ctx = lerContexto(pagina);
  registrar({
    titulo: "Escola e ano letivo",
    caminho: pagina.url,
    status: pagina.status,
    opcoes: [],
    campos: ctx ? { escola: ctx.escola, ano: ctx.ano, unidade_trabalho: ctx.unidadeTrabalho, crede: ctx.crede, municipio: ctx.municipio } : {},
    bruto: "",
    detalhes: [],
    erro: ctx ? null : "Não achei o código da escola ou o ano letivo na tela Mapa de Notas.",
  });
  if (!ctx) return passos;

  const etapa = async (titulo: string, caminho: string): Promise<RespostaPesquisa | null> => {
    try {
      const r = await pesquisar(cliente, caminho);
      registrar({ titulo, caminho, status: r.status, opcoes: r.opcoes, campos: r.campos, bruto: r.bruto, detalhes: [], erro: r.opcoes.length ? null : "Nenhuma opção na resposta." });
      return r;
    } catch (e) {
      if (e instanceof ErroSige && e.codigo === "sessao_expirada") throw e;
      registrar({ titulo, caminho, status: null, opcoes: [], campos: {}, bruto: "", detalhes: [], erro: e instanceof Error ? e.message : "Falha na pesquisa." });
      return null;
    }
  };

  // O relatório tem nomes e notas: fica só na memória e é descrito pelo formato, nunca pelo conteúdo.
  const relatorio = async (titulo: string, caminho: string): Promise<FormatoArquivo | null> => {
    try {
      const p = await cliente.pedir({ metodo: "GET", caminho, referencia: CAMINHO_MAPA_NOTAS, binario: true });
      if (ehTelaLogin(p.html)) throw new ErroSige("sessao_expirada", "A sessão do SIGE expirou. Entre de novo para continuar.");
      const bytes = p.bytes ?? new TextEncoder().encode(p.html);
      const formato = formatoDoArquivo(bytes);
      const erro = p.status >= 400 ? `O SIGE respondeu HTTP ${p.status}.` : formato === "vazio" ? "Resposta vazia." : null;
      registrar({ titulo, caminho, status: p.status, opcoes: [], campos: {}, bruto: "", detalhes: descreverArquivo(p, bytes), erro });
      return formato;
    } catch (e) {
      if (e instanceof ErroSige && e.codigo === "sessao_expirada") throw e;
      registrar({ titulo, caminho, status: null, opcoes: [], campos: {}, bruto: "", detalhes: [], erro: e instanceof Error ? e.message : "Falha no relatório." });
      return null;
    }
  };

  const ofertas = await etapa("Ofertas", caminhoOfertas(ctx));
  const periodos = await etapa("Períodos", caminhoPeriodos(ctx));
  const oferta = ofertas?.opcoes[0];
  if (!oferta) return passos;
  const turmas = await etapa("Turmas da 1ª oferta", caminhoTurmas(oferta.valor));
  const turma = turmas?.opcoes[0];
  const periodo = periodos?.opcoes[0];
  if (!turmas || !turma || !periodo) return passos;
  const disciplinas = await etapa(
    "Disciplinas da 1ª turma no 1º período",
    caminhoDisciplinas(ctx, turma.valor, periodo.valor, valorCampo(turmas.campos, "cd_CursoTpMapa")),
  );

  const doRelatorio = periodos?.opcoes.find((o) => /^[1-5]$/.test(o.valor)) ?? null;
  if (!doRelatorio) return passos;
  const pedido = { turma: turma.valor, periodo: doRelatorio.valor, semestre: valorCampo(disciplinas?.campos ?? {}, "nr_Semestre_Relatorio") || "0" };
  const formato = await relatorio("Relatório da 1ª turma (todas as disciplinas, XLS)", caminhoRelatorio(ctx, { ...pedido, formato: "xls" }));
  // Planilha binária ou PDF dão mais trabalho para ler: vale ver se o SIGE também gera o relatório em HTML.
  if (formato !== "html" && formato !== "planilha-xml" && formato !== "texto") {
    await relatorio("Relatório da 1ª turma em HTML (teste)", caminhoRelatorio(ctx, { ...pedido, formato: "html" }));
  }
  return passos;
}

const MAX_EXEMPLOS_TESTE = 8;
const MAX_RESPOSTA_TESTE = 900;

/** Texto anonimizado do teste, para colar junto com o mapa. */
export function testeComoTexto(passos: readonly PassoTeste[]): string {
  const linhas = ["## Teste da leitura (Mapa de Notas)"];
  for (const p of passos) {
    const situacao = p.erro ? `ERRO: ${p.erro}` : p.opcoes.length ? `${p.opcoes.length} opções` : "ok";
    linhas.push(`- ${p.titulo}: ${situacao}${p.status !== null ? ` · HTTP ${p.status}` : ""}`);
    if (p.caminho) linhas.push(`  endereço: ${mascararCaminho(p.caminho)}`);
    const campos = Object.entries(p.campos).map(([k, v]) => `${mascarar(k)} = ${v ? mascarar(v).slice(0, 30) : "(vazio)"}`);
    if (campos.length) linhas.push(`  campos: ${campos.join("; ")}`);
    if (p.opcoes.length) {
      const exemplos = p.opcoes.slice(0, MAX_EXEMPLOS_TESTE).map((o) => `${textoSeguro(o.texto, 50) || "(sem texto)"} = ${mascarar(o.valor).slice(0, 30)}`);
      linhas.push(`  exemplos: ${exemplos.join("; ")}${p.opcoes.length > MAX_EXEMPLOS_TESTE ? `; … e mais ${p.opcoes.length - MAX_EXEMPLOS_TESTE}` : ""}`);
    }
    if (p.bruto.trim()) linhas.push(`  resposta (início, anonimizada): ${codigoAnonimo(p.bruto, MAX_RESPOSTA_TESTE)}`);
    for (const d of p.detalhes) linhas.push(`  ${d}`);
  }
  return linhas.join("\n");
}
