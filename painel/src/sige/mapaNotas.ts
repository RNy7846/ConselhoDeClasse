// Leitura da tela "Mapa de Notas" do SIGE (Acadêmico > Relatórios > Mapa de Notas).
//
// A tela preenche as listas carregando scripts sob demanda: cada pesquisa (ofertas, períodos,
// turmas, disciplinas) devolve um JavaScript que monta as opções com `new Option(texto, valor)` e às
// vezes preenche campos ocultos. O painel nunca executa esse código: só lê opções e valores.

import { ErroSige, type PaginaSige, type PedidoSige } from "./cliente";
import { codigoAnonimo, mapearPagina, mascarar, mascararCaminho, pareceNome, textoSeguro } from "./mapa";
import { documento, ehTelaLogin } from "./paginas";
import { fluxosOle, lerXls, nomeColuna, type Aba, type Celula } from "./xls";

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

/** Nomes das partes de um arquivo OLE2 ("Workbook" no Excel 97-2003, "Book" no Excel 95). */
export function partesOle(bytes: Uint8Array): string[] {
  try {
    return [...fluxosOle(bytes).keys()].map((nome) => nome.replace(/[^\x20-\x7e]/g, "?"));
  } catch {
    return [];
  }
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

const MAX_ABAS_DESCRITAS = 3;
const MAX_LINHAS_INICIO = 16;
const MAX_LINHAS_FIM = 4;
const LINHAS_DE_ESTUDANTES = 2; // bastam para ver o formato; o resto fica de fora
const MAX_COLUNAS_DESCRITAS = 120;
const MAX_MESCLAS_DESCRITAS = 40;
const NUMERO_EM_TEXTO = /^[-+]?[\d.,]+%?$/;

const formaNumero = (n: number) => String(Number.isInteger(n) ? n : Math.round(n * 1000) / 1000).replace(/\d/g, "9");
/** Faixa de valores de uma coluna, só por categoria: o mínimo e o máximo exatos revelariam notas. */
function faixa(numeros: number[]): string {
  const menor = Math.min(...numeros);
  const maior = Math.max(...numeros);
  if (menor < 0) return "com negativos";
  if (maior <= 10) return "entre 0 e 10";
  if (maior <= 100) return "entre 0 e 100";
  return maior <= 9999 ? "até 4 dígitos" : "códigos longos";
}
const plural = (n: number, singular: string, varios: string) => `${n} ${n === 1 ? singular : varios}`;

/**
 * Estrutura das abas de uma planilha, sem nomes nem notas: números viram 9, textos que parecem
 * nomes ficam ocultos e, na coluna de nomes, tudo dali para baixo também (protege nomes que
 * escapariam do filtro). Mostra o cabeçalho, só 2 linhas de estudantes, o rodapé, as mesclas e o perfil
 * de cada coluna (por categoria, sem valores exatos).
 */
export function descreverPlanilha(abas: Aba[]): string[] {
  const saida = [`abas: ${abas.length}`];
  abas.slice(0, MAX_ABAS_DESCRITAS).forEach((aba, n) => {
    const grade = aba.linhas;
    const colunas = Math.min(MAX_COLUNAS_DESCRITAS, Math.max(0, ...grade.map((l) => l.length)));
    const primeiroNome = new Map<number, number>();
    const nomesPorColuna = new Map<number, number>();
    let numeros = 0;
    let textos = 0;
    grade.forEach((linha, li) =>
      linha.forEach((c, ci) => {
        if (typeof c === "number") numeros++;
        if (typeof c !== "string" || !c.trim()) return;
        textos++;
        if (!pareceNome(c.replace(/\s+/g, " ").trim())) return;
        nomesPorColuna.set(ci, (nomesPorColuna.get(ci) ?? 0) + 1);
        if (!primeiroNome.has(ci)) primeiroNome.set(ci, li);
      }),
    );
    const ocultarDesde = new Map([...primeiroNome].filter(([ci]) => (nomesPorColuna.get(ci) ?? 0) >= 2));
    const forma = (c: Celula, li: number, ci: number): string => {
      if (c === null) return "·";
      if (typeof c === "boolean") return "[sim/não]";
      if (typeof c === "number") return formaNumero(c);
      const t = c.replace(/\s+/g, " ").trim();
      if (!t) return "·";
      const desde = ocultarDesde.get(ci);
      if (desde !== undefined && li >= desde) return "[nome]";
      if (NUMERO_EM_TEXTO.test(t)) return `"${t.replace(/\d/g, "9")}"`;
      return textoSeguro(t, 30) || "·";
    };
    const mostrar = (li: number) => {
      const linha = (grade[li] ?? []).slice(0, colunas);
      let fim = linha.length;
      while (fim > 0 && (linha[fim - 1] === null || linha[fim - 1] === "")) fim--;
      return `  L${li + 1}: | ${linha.slice(0, fim).map((c, ci) => forma(c, li, ci)).join(" | ")} |`;
    };

    saida.push(
      `aba ${n + 1} "${textoSeguro(aba.nome, 30)}": ${grade.length} linhas × ${colunas} colunas · ${numeros} números · ${textos} textos · ${aba.mesclas.length} mesclas`,
    );
    const mesclas = [...aba.mesclas].sort((a, b) => a.linha1 - b.linha1 || a.coluna1 - b.coluna1);
    if (mesclas.length) {
      const lista = mesclas
        .slice(0, MAX_MESCLAS_DESCRITAS)
        .map((m) => `${nomeColuna(m.coluna1)}${m.linha1 + 1}:${nomeColuna(m.coluna2)}${m.linha2 + 1}`);
      saida.push(`  mesclas: ${lista.join(", ")}${mesclas.length > MAX_MESCLAS_DESCRITAS ? " …" : ""}`);
    }
    saida.push("  colunas:");
    for (let ci = 0; ci < colunas; ci++) {
      const valores = grade.map((l) => l[ci] ?? null);
      const nums = valores.filter((x): x is number => typeof x === "number");
      const txts = valores.filter((x): x is string => typeof x === "string" && x.trim() !== "");
      if (!nums.length && !txts.length) continue;
      const partes: string[] = [];
      if (nums.length) {
        const tipo = nums.every(Number.isInteger) ? "inteiro" : "com decimais";
        partes.push(`${plural(nums.length, "número", "números")} ${tipo === "inteiro" && nums.length > 1 ? "inteiros" : tipo}, ${faixa(nums)}`);
      }
      const comNumero = txts.filter((t) => NUMERO_EM_TEXTO.test(t.trim())).length;
      if (comNumero) partes.push(plural(comNumero, "texto com número", "textos com número"));
      if (txts.length > comNumero) {
        const desde = ocultarDesde.get(ci);
        partes.push(`${plural(txts.length - comNumero, "texto", "textos")}${desde !== undefined ? `, nomes a partir da L${desde + 1}` : ""}`);
      }
      saida.push(`    ${nomeColuna(ci)}: ${partes.join(" · ")}`);
    }
    const cheias = grade.map((_, li) => li).filter((li) => (grade[li] ?? []).some((c) => c !== null && c !== ""));
    const colunaNomes = [...ocultarDesde].sort((a, b) => a[1] - b[1])[0];
    if (colunaNomes) {
      // Com a coluna de nomes achada: cabeçalho, 2 estudantes e o que vem depois do último estudante.
      const [ci, primeiro] = colunaNomes;
      const temNome = (li: number) => {
        const c = grade[li]?.[ci];
        return typeof c === "string" && c.trim() !== "";
      };
      const ultimo = Math.max(...cheias.filter((li) => li >= primeiro && temNome(li)));
      const estudantes = cheias.filter((li) => li >= primeiro && li <= ultimo);
      saida.push("  cabeçalho:");
      for (const li of cheias.filter((l) => l < primeiro).slice(-MAX_LINHAS_INICIO)) saida.push(mostrar(li));
      saida.push(`  estudantes (${estudantes.length} linhas; as ${LINHAS_DE_ESTUDANTES} primeiras):`);
      for (const li of estudantes.slice(0, LINHAS_DE_ESTUDANTES)) saida.push(mostrar(li));
      const rodape = cheias.filter((l) => l > ultimo).slice(0, MAX_LINHAS_FIM);
      if (rodape.length) {
        saida.push("  rodapé:");
        for (const li of rodape) saida.push(mostrar(li));
      }
    } else {
      const inicio = cheias.slice(0, MAX_LINHAS_INICIO);
      const fim = cheias.slice(MAX_LINHAS_INICIO).slice(-MAX_LINHAS_FIM);
      saida.push("  primeiras linhas:");
      for (const li of inicio) saida.push(mostrar(li));
      if (fim.length) {
        const omitidas = cheias.length - inicio.length - fim.length;
        if (omitidas > 0) saida.push(`  … ${omitidas} linhas omitidas`);
        saida.push("  últimas linhas:");
        for (const li of fim) saida.push(mostrar(li));
      }
    }
  });
  if (abas.length > MAX_ABAS_DESCRITAS) saida.push(`… e mais ${abas.length - MAX_ABAS_DESCRITAS} abas`);
  return saida;
}

/** Descrição anonimizada de um arquivo de relatório: formato, tamanho e estrutura. */
export function descreverArquivo(pagina: PaginaSige, bytes: Uint8Array): string[] {
  const formato = formatoDoArquivo(bytes);
  const linhas = [`formato: ${ROTULO_FORMATO[formato]} · ${(bytes.length / 1024).toFixed(1).replace(".", ",")} KB · endereço final ${mascararCaminho(pagina.url)}`];
  if (formato === "excel-binario") {
    linhas.push(`partes do arquivo: ${partesOle(bytes).join(", ") || "(não li)"}`);
    try {
      linhas.push(...descreverPlanilha(lerXls(bytes)));
    } catch (e) {
      linhas.push(`não consegui ler a planilha: ${e instanceof Error ? e.message : "erro desconhecido"}`);
    }
  }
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

  // Relatório de um período (1 a 5) e o de média anual (0), os dois com todas as disciplinas da turma.
  const semestre = valorCampo(disciplinas?.campos ?? {}, "nr_Semestre_Relatorio") || "0";
  const doPeriodo = periodos?.opcoes.find((o) => /^[1-5]$/.test(o.valor)) ?? null;
  if (doPeriodo) {
    await relatorio(
      `Relatório da 1ª turma, período ${doPeriodo.valor} (XLS)`,
      caminhoRelatorio(ctx, { turma: turma.valor, periodo: doPeriodo.valor, semestre, formato: "xls" }),
    );
  }
  if (periodos?.opcoes.some((o) => o.valor === "0")) {
    await relatorio("Relatório da 1ª turma, média anual (XLS)", caminhoRelatorio(ctx, { turma: turma.valor, periodo: "0", semestre, formato: "xls" }));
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
