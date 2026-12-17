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
  caminhoTurmas,
  lerContexto,
  opcoesDaResposta,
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

function sigeFalso(respostas: Record<string, string | Error>) {
  const pedidos: PedidoSige[] = [];
  const cliente: Pedinte = {
    async pedir(pedido) {
      pedidos.push(pedido);
      const nome = pedido.caminho.split("?")[0]?.split("/").at(-1) ?? "";
      const resposta = respostas[nome];
      if (resposta instanceof Error) throw resposta;
      return { status: 200, url: pedido.caminho, html: resposta ?? "" };
    },
  };
  return { cliente, pedidos };
}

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
  it("percorre escola, ofertas, períodos, turmas e disciplinas na ordem da tela", async () => {
    const { cliente, pedidos } = sigeFalso({
      "pesquisaOfertaItens.asp": OFERTAS,
      "PesquisaPeriodos.asp": PERIODOS,
      "PesquisaTurmas.asp": TURMAS,
      "PesquisaDisciplinas.asp": DISCIPLINAS,
    });
    const andamento: number[] = [];
    const passos = await testarLeitura(cliente, PAGINA, (p) => andamento.push(p.length));
    expect(passos.map((p) => [p.titulo, p.opcoes.length, p.erro])).toEqual([
      ["Escola e ano letivo", 0, null],
      ["Ofertas", 2, null],
      ["Períodos", 4, null],
      ["Turmas da 1ª oferta", 2, null],
      ["Disciplinas da 1ª turma no 1º período", 2, null],
    ]);
    expect(andamento).toEqual([1, 2, 3, 4, 5]);
    expect(pedidos.map((p) => p.caminho)).toEqual([
      caminhoOfertas(lerContexto(PAGINA)!),
      caminhoPeriodos(lerContexto(PAGINA)!),
      caminhoTurmas("4321"),
      caminhoDisciplinas(lerContexto(PAGINA)!, "778899", "1", "7"),
    ]);
    expect(pedidos.every((p) => p.metodo === "GET" && p.referencia === CAMINHO_MAPA_NOTAS)).toBe(true);
  });

  it("gera um texto sem códigos longos nem nomes", async () => {
    const { cliente } = sigeFalso({
      "pesquisaOfertaItens.asp": OFERTAS,
      "PesquisaPeriodos.asp": PERIODOS,
      "PesquisaTurmas.asp": TURMAS,
      "PesquisaDisciplinas.asp": DISCIPLINAS,
    });
    const texto = testeComoTexto(await testarLeitura(cliente, PAGINA));
    expect(texto).toContain("## Teste da leitura (Mapa de Notas)");
    expect(texto).toContain("- Períodos: 4 opções · HTTP 200");
    expect(texto).toContain("campos: nr_Semestre = 0; cd_CursoTpMapa = 7");
    expect(texto).toContain("ENSINO MÉDIO - 1ª SÉRIE = 4321");
    expect(texto).toContain("MATEMÁTICA - [nome] = 55");
    expect(texto).not.toMatch(/23999999|1234567|778899|JOSÉ|MARIA|SOUZA/);
  });

  it("continua quando uma pesquisa falha e para quando falta o necessário", async () => {
    const { cliente, pedidos } = sigeFalso({ "pesquisaOfertaItens.asp": OFERTAS, "PesquisaPeriodos.asp": new Error("O SIGE demorou demais.") });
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
