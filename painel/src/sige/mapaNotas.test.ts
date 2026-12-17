// @vitest-environment happy-dom
// Respostas sintéticas no formato da tela Mapa de Notas (scripts com new Option); nomes e códigos inventados.

import { describe, expect, it } from "vitest";

import { ErroSige, type PaginaSige, type PedidoSige } from "./cliente";
import {
  CAMINHO_MAPA_NOTAS,
  camposDaResposta,
  caminhoDisciplinas,
  caminhoOfertas,
  caminhoPeriodos,
  caminhoRelatorio,
  caminhoTurmas,
  formaDasTabelas,
  formatoDoArquivo,
  lerContexto,
  opcoesDaResposta,
  partesOle,
  testarLeitura,
  testeComoTexto,
  type Pedinte,
} from "./mapaNotas";

const PAGINA: PaginaSige = {
  status: 200,
  url: CAMINHO_MAPA_NOTAS,
  html: `<html><head><script>
function onLoad() { carrega('23999999',2026); }
function carrega(ci_escola,nr_anoletivo) { if (ci_escola != "") { pesquisaOfertaItens(ci_escola,nr_anoletivo); } }
</script></head><body onload="onLoad()"><form name="frmCadastro" method="post" action="mapa_notas_frame.asp">
<select name="nr_AnoLetivo" id="nr_AnoLetivo"><option value="2027">2027</option><option value="2026" selected>2026</option></select>
<input type="hidden" name="cd_crede" id="cd_crede" value="21">
<input type="text" name="num_escOrigem" id="num_escOrigem" value="23999999">
<input type="hidden" name="cd_Unidade_Trabalho_Origem" id="cd_Unidade_Trabalho_Origem" value="1234567">
<input type="hidden" name="cd_municipio" id="cd_municipio" value="">
</form></body></html>`,
};

const OFERTAS = `document.forms[0].ci_ofertaitem.options.length = 0;
document.forms[0].ci_ofertaitem.options[0] = new Option('--- Selecione a Oferta ---','');
document.forms[0].ci_ofertaitem.options[1] = new Option('ENSINO M&Eacute;DIO - 1&ordf; S&Eacute;RIE','4321');
document.forms[0].ci_ofertaitem.options[2] = new Option("ENSINO MÉDIO - 2ª SÉRIE", 4322);
document.forms[0].ci_ofertaitem.disabled = false;`;
const PERIODOS = `var o = document.forms[0].cd_periodo; o.options[0] = new Option('--- Selecione o Período ---','');
o.options[1] = new Option('1º PERÍODO','1'); o.options[2] = new Option('2º PERÍODO','2');
o.options[3] = new Option('3º PERÍODO','3'); o.options[4] = new Option('4º PERÍODO','4');`;
const TURMAS = `document.forms[0].cd_turma.options[1] = new Option('1ª SÉRIE A - MANHÃ','778899');
document.forms[0].cd_turma.options[2] = new Option('1ª SÉRIE B - TARDE','778900');
document.getElementById('cd_CursoTpMapa').value = '7'; document.forms[0].nr_Semestre.value = 0;`;
const DISCIPLINAS = `document.forms[0].cd_disciplina.options[1] = new Option('MATEMÁTICA - JOSÉ DA SILVA','55');
document.forms[0].cd_disciplina.options[2] = new Option('L\\u00cdNGUA PORTUGUESA - MARIA DE SOUZA LIMA','56');`;

type Resposta = string | Uint8Array | Error;

function sigeFalso(respostas: Record<string, Resposta | ((pedido: PedidoSige) => Resposta)>) {
  const pedidos: PedidoSige[] = [];
  const cliente: Pedinte = {
    async pedir(pedido) {
      pedidos.push(pedido);
      const nome = pedido.caminho.split("?")[0]?.split("/").at(-1) ?? "";
      const definida = respostas[nome];
      const resposta = typeof definida === "function" ? definida(pedido) : definida;
      if (resposta instanceof Error) throw resposta;
      const bytes = resposta instanceof Uint8Array ? resposta : new TextEncoder().encode(resposta ?? "");
      const html = resposta instanceof Uint8Array ? new TextDecoder("windows-1252").decode(resposta) : (resposta ?? "");
      return { status: 200, url: pedido.caminho, html, ...(pedido.binario ? { bytes } : {}) };
    },
  };
  return { cliente, pedidos };
}

/** Arquivo OLE2 mínimo (como o do Excel 97-2003), só com o diretório. */
function oleFalso(): Uint8Array {
  const b = new Uint8Array(1536);
  b.set([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1], 0);
  const v = new DataView(b.buffer);
  v.setUint16(30, 9, true); // setores de 512 bytes
  v.setUint32(48, 0, true); // diretório no 1º setor depois do cabeçalho
  ["Root Entry", "Workbook"].forEach((nome, i) => {
    for (let k = 0; k < nome.length; k++) v.setUint16(512 + i * 128 + k * 2, nome.charCodeAt(k), true);
    v.setUint16(512 + i * 128 + 64, (nome.length + 1) * 2, true);
  });
  return b;
}

const RELATORIO_HTML = `<html><head><title>Mapa de Notas</title></head><body>
<table><tr><td>EEMTI ESCOLA TESTE</td></tr><tr><td>MAPA DE NOTAS - 1º PERÍODO</td></tr></table>
<table>
<tr><th>Nº</th><th>Matrícula</th><th>Aluno</th><th>ARTE</th><th>BIOLOGIA</th><th>Faltas</th></tr>
<tr><td>1</td><td>2026010203</td><td>ANA CLARA SOUSA LIMA</td><td>7,5</td><td>10,0</td><td>3</td></tr>
<tr><td>2</td><td>2026010204</td><td>BRUNO HENRIQUE COSTA</td><td>4,0</td><td>-</td><td>12</td></tr>
</table></body></html>`;

const RESPOSTAS = {
  "pesquisaOfertaItens.asp": OFERTAS,
  "PesquisaPeriodos.asp": PERIODOS,
  "PesquisaTurmas.asp": TURMAS,
  "PesquisaDisciplinas.asp": DISCIPLINAS,
  "relatorio.asp": (p: PedidoSige) => (p.caminho.includes("formato=html") ? RELATORIO_HTML : oleFalso()),
};

describe("respostas das pesquisas do Mapa de Notas", () => {
  it("lê as opções, com acentos em entidades HTML ou escapes, sem a vazia", () => {
    expect(opcoesDaResposta(OFERTAS)).toEqual([
      { valor: "4321", texto: "ENSINO MÉDIO - 1ª SÉRIE" },
      { valor: "4322", texto: "ENSINO MÉDIO - 2ª SÉRIE" },
    ]);
    expect(opcoesDaResposta(DISCIPLINAS)[1]).toEqual({ valor: "56", texto: "LÍNGUA PORTUGUESA - MARIA DE SOUZA LIMA" });
    expect(opcoesDaResposta(`<option value="">Selecione</option><option value="9">3ª SÉRIE</option>`)).toEqual([{ valor: "9", texto: "3ª SÉRIE" }]);
    expect(opcoesDaResposta("alert('erro')")).toEqual([]);
  });

  it("lê os campos que a resposta preenche", () => {
    expect(camposDaResposta(TURMAS)).toEqual({ cd_CursoTpMapa: "7", nr_Semestre: "0" });
  });

  it("acha escola, ano letivo e códigos de apoio na tela", () => {
    expect(lerContexto(PAGINA)).toEqual({ escola: "23999999", ano: "2026", unidadeTrabalho: "1234567", crede: "21", municipio: "" });
    const semOnLoad = { ...PAGINA, html: PAGINA.html.replace("carrega('23999999',2026);", "") };
    expect(lerContexto(semOnLoad)).toMatchObject({ escola: "23999999", ano: "2026" });
    expect(lerContexto({ ...PAGINA, html: "<html><body>Acesso negado</body></html>" })).toBeNull();
  });

  it("monta os mesmos endereços que a tela", () => {
    const ctx = lerContexto(PAGINA)!;
    expect(caminhoOfertas(ctx)).toBe("/Academico/Relatorios/MapaDeNotas/pesquisaOfertaItens.asp?cd_Escola=23999999&ci_OfertaItem=&nr_anoletivo=2026");
    expect(caminhoPeriodos(ctx)).toBe("/Academico/Relatorios/MapaDeNotas/PesquisaPeriodos.asp?cd_Escola=23999999&cd_periodo=&nr_anoletivo=2026");
    expect(caminhoTurmas("4321")).toBe("/Academico/Relatorios/MapaDeNotas/PesquisaTurmas.asp?ci_OfertaItem=4321&cd_turma=&nr_Semestre=");
    expect(caminhoDisciplinas(ctx, "778899", "1", "7")).toBe(
      "/Academico/Relatorios/MapaDeNotas/PesquisaDisciplinas.asp?cd_turma=778899&cd_cursotpmapa=7&cd_disciplina=&nr_anoletivo=2026&cd_unidade_trabalho=1234567&cd_periodo=1",
    );
    expect(caminhoTurmas("a b'&c")).toBe("/Academico/Relatorios/MapaDeNotas/PesquisaTurmas.asp?ci_OfertaItem=a%20b%27%26c&cd_turma=&nr_Semestre=");
  });
});

describe("teste da leitura", () => {
  it("percorre escola, ofertas, períodos, turmas, disciplinas e o relatório, na ordem da tela", async () => {
    const { cliente, pedidos } = sigeFalso(RESPOSTAS);
    const andamento: number[] = [];
    const passos = await testarLeitura(cliente, PAGINA, (p) => andamento.push(p.length));
    expect(passos.map((p) => [p.titulo, p.opcoes.length, p.erro])).toEqual([
      ["Escola e ano letivo", 0, null],
      ["Ofertas", 2, null],
      ["Períodos", 4, null],
      ["Turmas da 1ª oferta", 2, null],
      ["Disciplinas da 1ª turma no 1º período", 2, null],
      ["Relatório da 1ª turma (todas as disciplinas, XLS)", 0, null],
      ["Relatório da 1ª turma em HTML (teste)", 0, null],
    ]);
    expect(andamento).toEqual([1, 2, 3, 4, 5, 6, 7]);
    const ctx = lerContexto(PAGINA)!;
    expect(pedidos.map((p) => p.caminho)).toEqual([
      caminhoOfertas(ctx),
      caminhoPeriodos(ctx),
      caminhoTurmas("4321"),
      caminhoDisciplinas(ctx, "778899", "1", "7"),
      caminhoRelatorio(ctx, { turma: "778899", periodo: "1", formato: "xls" }),
      caminhoRelatorio(ctx, { turma: "778899", periodo: "1", formato: "html" }),
    ]);
    expect(pedidos.every((p) => p.metodo === "GET" && p.referencia === CAMINHO_MAPA_NOTAS)).toBe(true);
    expect(pedidos.map((p) => p.binario ?? false)).toEqual([false, false, false, false, true, true]);
    expect(passos[5]?.detalhes.slice(0, 2)).toEqual([
      expect.stringMatching(/^formato: planilha do Excel 97-2003 \(binária\) · 1,5 KB · endereço final \/Academico\/relatorio\.asp\?formato=xls&report=…/),
      "partes do arquivo: Root Entry, Workbook",
    ]);
  });

  it("gera um texto sem códigos longos nem nomes", async () => {
    const { cliente } = sigeFalso(RESPOSTAS);
    const texto = testeComoTexto(await testarLeitura(cliente, PAGINA));
    expect(texto).toContain("## Teste da leitura (Mapa de Notas)");
    expect(texto).toContain("- Períodos: 4 opções · HTTP 200");
    expect(texto).toContain("campos: nr_Semestre = 0; cd_CursoTpMapa = 7");
    expect(texto).toContain("ENSINO MÉDIO - 1ª SÉRIE = 4321");
    expect(texto).toContain("MATEMÁTICA - [nome] = 55");
    expect(texto).toContain("| Nº | Matrícula | Aluno | ARTE | BIOLOGIA | Faltas |");
    expect(texto).toContain("| 9 | 9999999999 | [texto oculto: parece um nome] | 9,9 | 99,9 | 9 |");
    expect(texto).not.toMatch(/23999999|1234567|778899|JOSÉ|MARIA|SOUZA|ANA CLARA|BRUNO|7,5|10,0|2026010203/);
  });

  it("continua quando uma pesquisa falha e para quando falta o necessário", async () => {
    const { cliente, pedidos } = sigeFalso({ ...RESPOSTAS, "PesquisaPeriodos.asp": new Error("O SIGE demorou demais."), "PesquisaTurmas.asp": "" });
    const passos = await testarLeitura(cliente, PAGINA);
    expect(passos.map((p) => p.erro)).toEqual([null, null, "O SIGE demorou demais.", "Nenhuma opção na resposta."]);
    expect(pedidos).toHaveLength(3); // sem período, não pede as disciplinas
  });

  it("avisa quando a tela não traz escola nem ano", async () => {
    const { cliente, pedidos } = sigeFalso({});
    const passos = await testarLeitura(cliente, { ...PAGINA, html: "<html><body>Sem acesso</body></html>" });
    expect(passos).toHaveLength(1);
    expect(passos[0]?.erro).toMatch(/código da escola/);
    expect(pedidos).toHaveLength(0);
  });

  it("interrompe se a sessão do SIGE expirou", async () => {
    const { cliente } = sigeFalso({ "pesquisaOfertaItens.asp": `<form><input type="password" name="nm_Senha"></form>` });
    await expect(testarLeitura(cliente, PAGINA)).rejects.toMatchObject({ codigo: "sessao_expirada" });
    expect(new ErroSige("sessao_expirada", "x")).toBeInstanceOf(Error);
  });
});

describe("relatório do Mapa de Notas", () => {
  const ctx = lerContexto(PAGINA)!;

  it("monta o mesmo endereço do botão Buscar", () => {
    const base =
      "/Academico/relatorio.asp?formato=xls&report=reports.MapaNotasReport&cd_turma=778899&tp_escola=E&nr_ano_letivo=2026" +
      "&cd_periodo=1&nr_semestre=0&cd_Crede=21&cd_municipio=&cd_Unidade_Trabalho_origem=1234567";
    expect(caminhoRelatorio(ctx, { turma: "778899", periodo: "1" })).toBe(base);
    expect(caminhoRelatorio(ctx, { turma: "778899", periodo: "1", disciplina: "55" })).toBe(`${base}&cd_disciplina=55`);
    expect(caminhoRelatorio(ctx, { turma: "778899", periodo: "0" })).toBe(
      "/Academico/relatorio.asp?formato=xls&report=reports.MapaNotasMediaAnualReport&cd_turma=778899&tp_escola=E&nr_ano_letivo=2026" +
        "&cd_periodo=0&nr_semestre=0&cd_Crede=21&cd_municipio=&cd_Unidade_Trabalho_origem=1234567&tipo=1",
    );
    expect(caminhoRelatorio(ctx, { turma: "778899", periodo: "6", disciplina: "55" })).toMatch(/MapaNotasMediaAnualReport.*&cd_disciplina=55&tipo=2$/);
    expect(() => caminhoRelatorio(ctx, { turma: "778899", periodo: "7" })).toThrow(/período 7/);
  });

  it("reconhece o formato pela assinatura do arquivo", () => {
    const texto = (t: string) => new TextEncoder().encode(t);
    expect(formatoDoArquivo(oleFalso())).toBe("excel-binario");
    expect(formatoDoArquivo(new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0]))).toBe("excel-xlsx");
    expect(formatoDoArquivo(texto("%PDF-1.4"))).toBe("pdf");
    expect(formatoDoArquivo(texto("  <html><table>"))).toBe("html");
    expect(formatoDoArquivo(texto('<?xml version="1.0"?><Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet">'))).toBe("planilha-xml");
    expect(formatoDoArquivo(texto("Nº;Aluno;ARTE\n1;X;7,5"))).toBe("texto");
    expect(formatoDoArquivo(texto(" \r\n"))).toBe("vazio");
    expect(formatoDoArquivo(new Uint8Array([1, 2, 3, 0, 255]))).toBe("desconhecido");
    expect(partesOle(oleFalso())).toEqual(["Root Entry", "Workbook"]);
    expect(partesOle(texto("<html>"))).toEqual([]);
  });

  it("descreve as tabelas pelo formato, sem nomes nem notas", () => {
    expect(formaDasTabelas(RELATORIO_HTML)).toEqual([
      "tabela 1: 2 linhas × 1 colunas",
      "  | EEMTI ESCOLA TESTE |",
      "  | MAPA DE NOTAS - 1º PERÍODO |",
      "tabela 2: 3 linhas × 6 colunas",
      "  | Nº | Matrícula | Aluno | ARTE | BIOLOGIA | Faltas |",
      "  | 9 | 9999999999 | [texto oculto: parece um nome] | 9,9 | 99,9 | 9 |",
      "  | 9 | 9999999999 | [texto oculto: parece um nome] | 9,9 | - | 99 |",
    ]);
    const xml = `<?xml version="1.0"?><Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet"><Worksheet ss:Name="Mapa"><Table>
<Row><Cell><Data ss:Type="String">Aluno</Data></Cell><Cell><Data ss:Type="String">ARTE</Data></Cell></Row>
<Row><Cell><Data ss:Type="String">ANA CLARA SOUSA LIMA</Data></Cell><Cell><Data ss:Type="Number">7.5</Data></Cell></Row>
</Table></Worksheet></Workbook>`;
    expect(formaDasTabelas(xml)).toEqual(["tabela 1: 2 linhas × 2 colunas", "  | Aluno | ARTE |", "  | [texto oculto: parece um nome] | 9.9 |"]);
  });
});
