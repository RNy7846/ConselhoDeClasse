// @vitest-environment happy-dom
// Páginas sintéticas no formato do SIGE (estrutura observada nas páginas públicas; sem dados reais).
import { describe, expect, it, vi } from "vitest";

import { ClienteSige, ErroSige, decodificar } from "./cliente";
import { entrarNoSige, usuarioMascarado, type Credenciais } from "./login";
import {
  caminhoDigitado,
  ehScript,
  funcoesDoCodigo,
  mapaComoTexto,
  mapearPagina,
  mascarar,
  mascararCaminho,
  ocultarNomes,
  pareceNome,
  scriptsDaPagina,
  semComentarios,
} from "./mapa";
import { lerFormularioLogin, mensagemAlerta, pareceSessaoExpirada } from "./paginas";

const MAIN = `<html><body><form name="frmAcesso" method="post"><input type="hidden" name="nrAcesso"></form>Módulos</body></html>`;
const TELA_LOGIN = `<html><head><title>SIGE Escola</title></head><body>
<form name="frmLogin" method="post" target="mainFrame">
<input type="hidden" name="professor" value="N"><input type="hidden" name="site" value="">
<input type="radio" name="nr_Codigo" value="1" checked> Estado
<input type="radio" name="nr_Codigo" value="33"> Município
<input type="text" name="nm_Login" maxlength="20" size="20">
<input type="password" name="nm_Senha" maxlength="15">
<input type="image" src="img/btn_entrar.gif" border="0">
<a href="javascript:esqueceuSenha()">Esqueceu a senha?</a>
</form></body></html>`;
const LOGIN_RECUSADO = `${TELA_LOGIN}<script language="javascript">alert('Usu\\u00e1rio ou senha inv\\u00e1lidos!\\nTente novamente.');</script>`.replace(
  "Usu\\u00e1rio ou senha inv\\u00e1lidos",
  "Usuário ou senha inválidos",
);
const POS_LOGIN = `<html><head><title>SIGE Escola - Acadêmico</title></head>
<frameset rows="90,*"><frame name="topFrame" src="academico/topo.asp"><frame name="mainFrame" src="academico/menu.asp?cd_Usuario=1234567&tp=A"></frameset></html>`;
const BLOQUEIO = `<html><head><title>Request Rejected</title></head><body>The requested URL was rejected. Please consult with your administrator.<br><br>Your support ID is: 9876543210123456789</body></html>`;

function latin1(texto: string): Uint8Array<ArrayBuffer> {
  return Uint8Array.from([...texto].map((c) => c.charCodeAt(0) & 0xff));
}

interface Chamada {
  corpo: { metodo: string; caminho: string; campos: [string, string][]; referencia: string | null };
  sessao: string | null;
}

/** fetch falso: responde em sequência e registra o que o painel enviou ao intermediário. */
function intermediarioFalso(respostas: { html?: string; url?: string; status?: number; sessao?: string; http?: number; json?: unknown }[]) {
  const chamadas: Chamada[] = [];
  const falso = vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
    const h = new Headers(init?.headers);
    chamadas.push({ corpo: JSON.parse(String(init?.body)) as Chamada["corpo"], sessao: h.get("X-Sige-Sessao") });
    const r = respostas.shift();
    if (!r) throw new TypeError("fetch failed");
    if (r.http && r.http !== 200) return new Response(JSON.stringify(r.json ?? {}), { status: r.http });
    return new Response(latin1(r.html ?? ""), {
      status: 200,
      headers: {
        "Content-Type": "text/html; charset=iso-8859-1",
        "X-Sige-Status": String(r.status ?? 200),
        "X-Sige-Url": r.url ?? "/",
        "X-Sige-Sessao": r.sessao ?? "ASPSESSIONIDX=abc; TS01=def",
      },
    });
  });
  return { falso, chamadas };
}

function cliente(fetchFalso: typeof fetch, esperas: number[] = []) {
  let relogio = 0;
  return new ClienteSige("https://intermediario.exemplo.workers.dev", {
    fetch: fetchFalso,
    pausaMs: 1200,
    agora: () => relogio,
    esperar: async (ms) => {
      esperas.push(ms);
      relogio += ms;
    },
  });
}

const credenciais = (senha = "segredo123"): Credenciais => ({ usuario: " gestor01 ", senha, rede: "municipio" });

describe("cliente do intermediário", () => {
  it("decodifica ISO-8859-1 e UTF-8", () => {
    expect(decodificar(latin1("Município").buffer, "text/html; charset=iso-8859-1")).toBe("Município");
    expect(decodificar(new TextEncoder().encode("Município").buffer as ArrayBuffer, "text/html; charset=utf-8")).toBe("Município");
  });

  it("guarda a sessão em memória, pausa entre requisições e encerra", async () => {
    const { falso, chamadas } = intermediarioFalso([{ html: "a", sessao: "S=1" }, { html: "b", sessao: "S=2" }]);
    const esperas: number[] = [];
    const c = cliente(falso as unknown as typeof fetch, esperas);
    await c.pedir({ metodo: "GET", caminho: "/main.html" });
    expect(c.temSessao).toBe(true);
    const p = await c.pedir({ metodo: "GET", caminho: "/x.asp" });
    expect(p.html).toBe("b");
    expect(chamadas.map((x) => x.sessao)).toEqual([null, "S=1"]);
    expect(esperas).toEqual([1200]); // a 2ª requisição esperou a pausa mínima
    c.encerrar();
    expect(c.temSessao).toBe(false);
  });

  it("repete leituras com espera crescente, mas nunca envios de formulário", async () => {
    const leitura = intermediarioFalso([{ http: 502, json: { mensagem: "falha" } }, { http: 502, json: {} }, { html: "ok" }]);
    const esperas: number[] = [];
    const c = cliente(leitura.falso as unknown as typeof fetch, esperas);
    expect((await c.pedir({ metodo: "GET", caminho: "/" })).html).toBe("ok");
    expect(esperas).toEqual([1000, 200, 2000]); // espera crescente + o que faltava da pausa mínima de 1,2 s

    const envio = intermediarioFalso([{ http: 502, json: { mensagem: "falha" } }, { html: "não deveria" }]);
    const c2 = cliente(envio.falso as unknown as typeof fetch);
    await expect(c2.pedir({ metodo: "POST", caminho: "/login.asp", campos: [["a", "b"]] })).rejects.toMatchObject({ codigo: "rede" });
    expect(envio.falso).toHaveBeenCalledTimes(1);
  });

  it("explica quando o site não está autorizado no intermediário", async () => {
    const { falso } = intermediarioFalso([{ http: 403, json: { erro: "origem_nao_permitida" } }]);
    await expect(cliente(falso as unknown as typeof fetch).pedir({ metodo: "GET", caminho: "/" })).rejects.toThrow("ORIGENS_PERMITIDAS");
  });

  it("recusa endereço de intermediário sem https", () => {
    expect(() => new ClienteSige("http://exemplo.com")).toThrow(ErroSige);
    expect(() => new ClienteSige("http://localhost:8787")).not.toThrow();
  });
});

describe("páginas do SIGE", () => {
  it("lê o formulário de login na ordem do navegador", () => {
    const f = lerFormularioLogin({ status: 200, url: "/login.asp", html: TELA_LOGIN });
    expect(f?.acao).toBe("/login.asp");
    expect(f?.maxUsuario).toBe(20);
    expect(f?.maxSenha).toBe(15);
    expect(f?.campos).toEqual([
      ["professor", "N"],
      ["site", ""],
      { papel: "rede", nome: "nr_Codigo" },
      { papel: "usuario", nome: "nm_Login" },
      { papel: "senha", nome: "nm_Senha" },
      { papel: "clique", nome: "" },
    ]);
  });

  it("extrai a mensagem do alert e reconhece sessão expirada", () => {
    expect(mensagemAlerta(LOGIN_RECUSADO)).toBe("Usuário ou senha inválidos! Tente novamente.");
    expect(mensagemAlerta("<p>nada</p>")).toBeNull();
    expect(pareceSessaoExpirada({ status: 200, url: "/x", html: "Sua sessão expirou. Efetue login novamente." })).toBe(true);
    expect(pareceSessaoExpirada({ status: 200, url: "/x", html: POS_LOGIN })).toBe(false);
  });
});

describe("login", () => {
  it("segue o caminho do navegador e apaga a senha", async () => {
    const { falso, chamadas } = intermediarioFalso([
      { html: MAIN, url: "/main.html" },
      { html: TELA_LOGIN, url: "/login.asp" },
      { html: POS_LOGIN, url: "/academico/inicio.asp" },
    ]);
    const c = cliente(falso as unknown as typeof fetch);
    const cred = credenciais();
    const etapas: string[] = [];
    const pagina = await entrarNoSige(c, cred, (e) => etapas.push(e), () => 0.5);

    expect(pagina.url).toBe("/academico/inicio.asp");
    expect(cred.senha).toBe(""); // descartada
    expect(etapas).toEqual(["abrindo", "tela_login", "entrando"]);
    expect(chamadas.map((x) => [x.corpo.metodo, x.corpo.caminho])).toEqual([
      ["GET", "/main.html"],
      ["POST", "/login.asp"],
      ["POST", "/login.asp"],
    ]);
    expect(chamadas[1]?.corpo.campos).toEqual([
      ["nrAcesso", "1"],
      ["professor", "N"],
    ]);
    expect(chamadas[2]?.corpo.campos).toEqual([
      ["professor", "N"],
      ["site", ""],
      ["nr_Codigo", "33"],
      ["nm_Login", "gestor01"],
      ["nm_Senha", "segredo123"],
      ["x", "25"],
      ["y", "9"],
    ]);
    expect(chamadas[2]?.sessao).toBe("ASPSESSIONIDX=abc; TS01=def");
  });

  it("senha recusada: mostra a mensagem do SIGE, apaga a senha e a sessão", async () => {
    const { falso } = intermediarioFalso([{ html: MAIN }, { html: TELA_LOGIN }, { html: LOGIN_RECUSADO, url: "/login.asp" }]);
    const c = cliente(falso as unknown as typeof fetch);
    const cred = credenciais();
    await expect(entrarNoSige(c, cred)).rejects.toMatchObject({
      codigo: "credenciais",
      message: "O SIGE respondeu: “Usuário ou senha inválidos! Tente novamente.”",
    });
    expect(cred.senha).toBe("");
    expect(c.temSessao).toBe(false);
  });

  it("não envia nada sem usuário e senha, nem senha maior que o campo", async () => {
    const vazio = intermediarioFalso([]);
    await expect(entrarNoSige(cliente(vazio.falso as unknown as typeof fetch), credenciais(""))).rejects.toMatchObject({ codigo: "credenciais" });
    expect(vazio.falso).not.toHaveBeenCalled();

    const longa = intermediarioFalso([{ html: MAIN }, { html: TELA_LOGIN }]);
    const cred = credenciais("x".repeat(16));
    await expect(entrarNoSige(cliente(longa.falso as unknown as typeof fetch), cred)).rejects.toThrow("no máximo 15");
    expect(longa.falso).toHaveBeenCalledTimes(2); // a senha não chegou a ser enviada
    expect(cred.senha).toBe("");
  });

  it("reconhece o bloqueio do firewall, CAPTCHA e tela desconhecida", async () => {
    const bloqueio = intermediarioFalso([{ html: BLOQUEIO }]);
    await expect(entrarNoSige(cliente(bloqueio.falso as unknown as typeof fetch), credenciais())).rejects.toMatchObject({ codigo: "bloqueado" });

    const captcha = intermediarioFalso([{ html: MAIN }, { html: `${TELA_LOGIN}<div class="g-recaptcha"></div>` }]);
    await expect(entrarNoSige(cliente(captcha.falso as unknown as typeof fetch), credenciais())).rejects.toMatchObject({ codigo: "captcha" });

    const mudou = intermediarioFalso([{ html: MAIN }, { html: "<form><input name='usuario'></form>" }]);
    await expect(entrarNoSige(cliente(mudou.falso as unknown as typeof fetch), credenciais())).rejects.toMatchObject({ codigo: "pagina_inesperada" });
  });
});

describe("mapa de páginas", () => {
  it("anonimiza dados pessoais", () => {
    expect(mascarar("CPF 123.456.789-09, nasc. 03/04/2010, tel (85) 99876-5432, a@b.com, matrícula 2026010203")).toBe(
      "CPF [cpf], nasc. [data], tel [telefone], [e-mail], matrícula ##########",
    );
    expect(mascararCaminho("/academico/aluno.asp?cd_Aluno=1234567&nm=Ana%20Silva&tp=A&ano=2026")).toBe(
      "/academico/aluno.asp?cd_Aluno=…&nm=…&tp=A&ano=…",
    );
    expect(pareceNome("Ana Silva Costa")).toBe(true);
    expect(pareceNome("Maria Eduarda de Lima")).toBe(true);
    expect(pareceNome("Lançamento de Notas")).toBe(false);
    expect(pareceNome("Diário de Classe")).toBe(false);
    expect(pareceNome("Turma A")).toBe(false);
    expect(pareceNome("Relatórios")).toBe(false);
  });

  it("descreve frames, links, formulários e tabelas sem os dados", () => {
    const html = `<html><head><title>Menu</title></head><body>
      <a href="notas/lancar.asp?cd_Turma=123456">Lançamento de Notas</a>
      <a href="aluno.asp?id=987654">Ana Silva Costa</a>
      <a href="sair.asp">Sair</a>
      <a href="javascript:abrir('relatorios/boletim.asp')">Boletim</a>
      <a href="https://outro.site/x">Externo</a>
      <span onclick="location.href='frequencia/consulta.asp'">Frequência</span>
      <form name="frmBusca" action="busca.asp" method="post"><input name="cd_Turma" value="123456"><select name="ano"><option>2025</option><option>2026</option></select></form>
      <table><tr><th>Nome</th><th>Nota</th><th>Faltas</th></tr><tr><td>Ana Silva</td><td>7,5</td><td>2</td></tr></table>
      <table><tr><td>Ana Silva Costa</td><td>8,0</td></tr><tr><td>Breno Lima</td><td>5,0</td></tr></table>
    </body></html>`;
    const mapa = mapearPagina({ status: 200, url: "/academico/menu.asp", html });
    expect(mapa.titulo).toBe("Menu");
    const porTexto = Object.fromEntries(mapa.links.map((l) => [l.texto, l]));
    expect(porTexto["Lançamento de Notas"]).toEqual({
      texto: "Lançamento de Notas",
      destino: "/academico/notas/lancar.asp?cd_Turma=…",
      caminho: "/academico/notas/lancar.asp?cd_Turma=123456",
    });
    expect(porTexto["[texto oculto: parece um nome]"]?.destino).toBe("/academico/aluno.asp?id=…");
    expect(porTexto["Sair"]?.caminho).toBeNull(); // nunca abre "Sair"
    expect(porTexto["Boletim"]?.caminho).toBe("/academico/relatorios/boletim.asp");
    expect(porTexto["Externo"]).toMatchObject({ destino: "(outro site)", caminho: null });
    expect(porTexto["Frequência"]?.caminho).toBe("/academico/frequencia/consulta.asp");
    expect(mapa.formularios).toEqual([{ nome: "frmBusca", metodo: "POST", acao: "/academico/busca.asp", campos: ["cd_Turma: text", "ano: select (2 opções)"] }]);
    expect(mapa.tabelas).toEqual([
      { linhas: 2, colunas: 3, cabecalho: ["Nome", "Nota", "Faltas"] },
      { linhas: 2, colunas: 2, cabecalho: [] }, // 1ª linha com nomes não é cabeçalho
    ]);

    const texto = mapaComoTexto([mapa]);
    expect(texto).not.toMatch(/123456|987654|Ana Silva|Breno/);
    expect(texto).toContain("Formulário frmBusca POST → /academico/busca.asp");
  });

  it("mapeia o frameset depois do login", () => {
    const mapa = mapearPagina({ status: 200, url: "/academico/inicio.asp", html: POS_LOGIN });
    expect(mapa.frames.map((f) => [f.texto, f.destino, f.caminho])).toEqual([
      ["topFrame", "/academico/academico/topo.asp", "/academico/academico/topo.asp"],
      ["mainFrame", "/academico/academico/menu.asp?cd_Usuario=…&tp=A", "/academico/academico/menu.asp?cd_Usuario=1234567&tp=A"],
    ]);
  });
});

// Página de relatório no formato típico do Acadêmico (sintética): filtros em listas, oferta
// carregada por AJAX ao escolher a turma e exportação por botões.
const MATERIAL_ESCRITURACAO = `<html><head><title>Material de Escrituração</title>
<script src="../../js/funcoes.js"></script>
<script>
function carregaOferta(turma) { var x = new XMLHttpRequest(); x.open("GET", "ajax/ofertas.asp?cd_turma=" + turma, false); }
function gerar(formato) { window.open('MaterialEscrituracaoImprimir.asp?formato=' + formato); }
</script></head><body>
<form name="frmRelatorio" method="post" action="MaterialEscrituracao.asp">
<input type="hidden" name="acao" value="listar"><input type="hidden" name="cd_Escola" value="23456789">
<select name="nr_AnoLetivo"><option value="2026" selected>2026</option><option value="2025">2025</option></select>
<select name="cd_Turma" onchange="carregaOferta(this.value)"><option value="">Selecione</option>
<option value="123456">1º ANO A - MANHÃ</option><option value="123457">2º ANO B - TARDE</option></select>
<select name="cd_Oferta"><option value="987654">MATEMÁTICA - JOSÉ DA SILVA</option>
<option value="987655">LÍNGUA PORTUGUESA - MARIA DE SOUZA LIMA</option></select>
<input type="button" value="Gerar PDF" onclick="gerar('pdf')">
<input type="button" value="Exportar XLS" onclick="gerar('xls')">
<input type="submit" value="Pesquisar">
</form></body></html>`;

describe("mapa de páginas de relatório", () => {
  it("oculta nomes dentro de textos maiores", () => {
    expect(ocultarNomes("MATEMÁTICA - JOSÉ DA SILVA")).toBe("MATEMÁTICA - [nome]");
    expect(ocultarNomes("Aluno: Ana Clara de Sousa (matriculado)")).toBe("Aluno: [nome] (matriculado)");
    expect(ocultarNomes("1º ANO A - MANHÃ")).toBe("1º ANO A - MANHÃ");
    expect(ocultarNomes("LÍNGUA PORTUGUESA")).toBe("LÍNGUA PORTUGUESA");
    expect(ocultarNomes("PLANO DE AULA")).toBe("PLANO DE AULA");
    expect(ocultarNomes("ENTURMAÇÃO EM LOTE")).toBe("ENTURMAÇÃO EM LOTE");
  });

  it("descreve listas, botões e scripts sem nomes nem códigos", () => {
    const mapa = mapearPagina({ status: 200, url: "/Academico/Relatorios/Aluno/MaterialEscrituracao.asp", html: MATERIAL_ESCRITURACAO });
    expect(mapa.listas).toEqual([
      { nome: "nr_AnoLetivo", opcoes: 2, exemplos: ["2026 = 2026", "2025 = 2025"], aoMudar: null },
      {
        nome: "cd_Turma",
        opcoes: 3,
        exemplos: ["Selecione = (vazio)", "1º ANO A - MANHÃ = ######", "2º ANO B - TARDE = ######"],
        aoMudar: "carregaOferta(this.value)",
      },
      { nome: "cd_Oferta", opcoes: 2, exemplos: ["MATEMÁTICA - [nome] = ######", "LÍNGUA PORTUGUESA - [nome] = ######"], aoMudar: null },
    ]);
    expect(mapa.botoes).toEqual([
      { texto: "Gerar PDF", acao: "gerar('pdf')" },
      { texto: "Exportar XLS", acao: "gerar('xls')" },
      { texto: "Pesquisar", acao: "envia o formulário" },
    ]);
    expect(mapa.scripts).toEqual({ externos: ["/Academico/js/funcoes.js"], lidos: 0, funcoes: ["carregaOferta", "gerar"], ajax: true });
    expect(mapa.formularios[0]?.campos).toEqual([
      "acao: hidden = listar",
      "cd_Escola: hidden",
      "nr_AnoLetivo: select (2 opções)",
      "cd_Turma: select (3 opções)",
      "cd_Oferta: select (2 opções)",
    ]);
    expect(mapa.links.map((l) => l.caminho)).toEqual(
      expect.arrayContaining([
        "/Academico/Relatorios/Aluno/ajax/ofertas.asp?cd_turma=",
        "/Academico/Relatorios/Aluno/MaterialEscrituracaoImprimir.asp?formato=",
      ]),
    );

    const texto = mapaComoTexto([mapa]);
    expect(texto).not.toMatch(/JOSÉ|SILVA|MARIA|SOUZA|123456|987654|23456789/);
    expect(texto).toContain("Lista cd_Turma (3 opções) · ao mudar: carregaOferta(this.value)");
    expect(texto).toContain("- Exportar XLS → gerar('xls')");
    expect(texto).toContain("Scripts: (usa AJAX)");
  });

  it("abre páginas pelo endereço digitado, só no SIGE", () => {
    expect(caminhoDigitado(" https://sige.seduc.ce.gov.br/Academico/Relatorios/Aluno/MaterialEscrituracao.asp ")).toBe(
      "/Academico/Relatorios/Aluno/MaterialEscrituracao.asp",
    );
    expect(caminhoDigitado("/Academico/index.asp?tp=A")).toBe("/Academico/index.asp?tp=A");
    expect(caminhoDigitado("Academico/index.asp")).toBe("/Academico/index.asp");
    expect(() => caminhoDigitado("")).toThrow(/Digite/);
    expect(() => caminhoDigitado("https://golpe.example/Academico/index.asp")).toThrow(/só dá para abrir páginas do SIGE/i);
    expect(() => caminhoDigitado("https://sige.seduc.ce.gov.br/sair.asp")).toThrow(/Sair/);
    expect(() => caminhoDigitado("https://usuario:senha@sige.seduc.ce.gov.br/x.asp")).toThrow(/inválido/);
  });

  it("mostra o usuário mascarado", () => {
    expect(usuarioMascarado("12345678901")).toBe("••••••••901");
    expect(usuarioMascarado("ana")).toBe("ana");
  });
});

// Tela "Mapa de Notas" sintética: turmas carregadas por AJAX num arquivo .js e formato PDF ou XLS.
const MAPA_NOTAS = `<html><head><title>Mapa de Notas</title>
<script src="/Academico/js/jquery-1.4.2.min.js"></script>
<script src="js/mapa_notas.js"></script>
<script src="https://outro.exemplo/rastreio.js"></script>
<script>function buscar() { window.open('mapa_notas_rel.asp?formato=' + formato() + '&cd_turma=' + turma()); }</script>
</head><body><form name="frmMapa" method="post" action="mapa_notas.asp?Inc_Alt=P">
<select name="nr_Ano"><option value="2026" selected>2026</option></select>
<select name="cd_Oferta" onchange="carregaTurmas(this.value)"><option value="">--- Selecione a Oferta ---</option>
<option value="4321">ENSINO MÉDIO - 1ª SÉRIE</option></select>
<select name="cd_Turma" disabled><option value="">--- Selecione a Turma ---</option></select>
<select name="cd_Periodo"><option value="">--- Selecione o período ---</option><option value="1">1º PERÍODO</option></select>
<input type="radio" name="formato" value="PDF" checked> PDF <input type="radio" name="formato" value="XLS"> XLS
<input type="button" value="Buscar" onclick="buscar()">
</form></body></html>`;
const MAPA_NOTAS_JS = `function carregaTurmas(oferta) {
  $.get("/Academico/Ajax/turmas.asp?cd_oferta=" + oferta, function (r) { $("#cd_Turma").html(r); });
}
function carregaDisciplinas(turma) { $.get("../Ajax/disciplinas.asp?cd_turma=" + turma); }`;

describe("mapa de telas com listas que se preenchem sozinhas", () => {
  const pagina = { status: 200, url: "/Academico/Relatorios/MapaDeNotas/mapa_notas.asp?Inc_Alt=P", html: MAPA_NOTAS };

  it("escolhe só os scripts do próprio SIGE, sem bibliotecas", () => {
    expect(scriptsDaPagina(pagina)).toEqual(["/Academico/Relatorios/MapaDeNotas/js/mapa_notas.js"]);
    expect(ehScript("/a/b.js")).toBe(true);
    expect(ehScript("/a/b.js?v=2")).toBe(true);
    expect(ehScript("/a/b.asp?x=.js")).toBe(false);
    expect(scriptsDaPagina({ status: 200, url: "/js/x.js", html: MAPA_NOTAS })).toEqual([]);
  });

  it("junta os endereços dos arquivos .js e os valores das opções PDF/XLS", () => {
    const mapa = mapearPagina({ ...pagina, scripts: [{ url: "/Academico/Relatorios/MapaDeNotas/js/mapa_notas.js", codigo: MAPA_NOTAS_JS }] });
    expect(mapa.links).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ texto: "(script)", destino: "/Academico/Relatorios/MapaDeNotas/mapa_notas_rel.asp?formato=…" }),
        expect.objectContaining({ texto: "(arquivo mapa_notas.js)", destino: "/Academico/Ajax/turmas.asp?cd_oferta=…" }),
        expect.objectContaining({ texto: "(arquivo mapa_notas.js)", destino: "/Academico/Relatorios/Ajax/disciplinas.asp?cd_turma=…" }),
      ]),
    );
    expect(mapa.scripts).toMatchObject({ lidos: 1, ajax: true });
    expect(mapa.scripts.funcoes).toEqual(expect.arrayContaining(["buscar", "carregaTurmas", "carregaDisciplinas"]));
    expect(mapa.formularios[0]?.acao).toBe("/Academico/Relatorios/MapaDeNotas/mapa_notas.asp?Inc_Alt=P");
    expect(mapa.formularios[0]?.campos).toEqual(expect.arrayContaining(["formato: radio = PDF", "formato: radio = XLS"]));
    const texto = mapaComoTexto([mapa]);
    expect(texto).toContain("1 arquivo lido");
    expect(texto).toContain("ao mudar: carregaTurmas(this.value)");
  });

  it("sem os arquivos .js, o mapa sai igual, só sem os endereços deles", () => {
    const mapa = mapearPagina(pagina);
    expect(mapa.scripts.lidos).toBe(0);
    expect(mapa.links.some((l) => l.texto.startsWith("(arquivo"))).toBe(false);
  });

  it("mapeia um arquivo .js aberto pelo endereço", () => {
    const mapa = mapearPagina({ status: 200, url: "/Academico/Relatorios/MapaDeNotas/js/mapa_notas.js", html: MAPA_NOTAS_JS });
    // Sozinho, o arquivo não diz qual página o carrega: endereços relativos partem da pasta dele.
    expect(mapa.links.map((l) => l.destino)).toEqual(["/Academico/Ajax/turmas.asp?cd_oferta=…", "/Academico/Relatorios/MapaDeNotas/Ajax/disciplinas.asp?cd_turma=…"]);
    expect(mapa.scripts).toEqual({ externos: [], lidos: 0, funcoes: ["carregaTurmas", "carregaDisciplinas"], ajax: true });
    expect(mapa.formularios).toEqual([]);
  });
});

// Tela parecida com a real: funções no próprio HTML, comentários com nome e dados que não podem vazar.
const MAPA_NOTAS_REAL = `<html><head><title>Mapa de Notas</title>
<script src="/js/funcoes.js"></script>
<script>
// Alterado por Joana Ribeiro Matos em 12/03/2019
var cpfUsuario = '123.456.789-09';
function carrega(escola, ano) { pesquisaOfertaItens(escola, ano); }
function pesquisaOfertaItens(escola, ano) {
  /* busca as ofertas da escola */
  $.get("pesquisaOfertaItens.asp?cd_Escola=" + escola + "&nr_AnoLetivo=" + ano, function (r) { if (r) { $("#ci_ofertaitem").html(r); } });
}
function carregaTurma(oferta) { $("#cd_turma").load("PesquisaTurmas.asp?ci_OfertaItem=" + oferta + "&x={y}"); }
function handleOferta(sel) { document.getElementById('ds_OfertaItem').value = sel.value; }
function GerarRelatorios() {
  var f = document.frmCadastro;
  if (f.cd_turma.value == "") { alert("Selecione a Turma"); return; }
  f.action = "mapa_notas_frame.asp?escola=23999999"; f.target = "ifrRelatorio"; f.submit();
}
function retira_acentos(t) { return t.replace(/[áà]/g, "a"); }
var professorPadrao = "Carlos Eduardo Nogueira";
</script></head><body onload="onLoad()">
<form name="frmCadastro" method="post" action="mapa_notas_frame.asp">
<input type="text" name="num_escOrigem" value="23999999">
<select name="nr_AnoLetivo" onchange="javascript:carrega(document.getElementById('num_escOrigem').value,this.value);">
<option value="2026">2026</option></select>
<select name="ci_ofertaitem" onchange="javascript: carregaTurma(this.value); handleOferta(this);"><option value="">--- Selecione a Oferta ---</option></select>
<a href="javascript:imprimir();">Imprimir</a>
<input type="button" name="btnPesquisar" value="Buscar" onclick="javascript:GerarRelatorios();">
</form></body></html>`;
const FUNCOES_JS = `function imprimir() { window.print(); }
function pesquisaProfessor() { window.open("/Consulta/Professor.asp"); }`;

describe("código das funções no mapa", () => {
  it("tira comentários sem estragar strings", () => {
    expect(semComentarios(`var u = "http://x/y"; // comentário\nvar z = 1; /* outro */ var w = '/*a*/';`)).toBe(
      `var u = "http://x/y"; \nvar z = 1;   var w = '/*a*/';`,
    );
  });

  it("separa cada função, mesmo com chaves dentro de strings", () => {
    const funcoes = funcoesDoCodigo(`function a() { var s = "}"; if (x) { y(); } } function b(p) { return '{'; }`);
    expect(funcoes.get("a")).toBe(`function a() { var s = "}"; if (x) { y(); } }`);
    expect(funcoes.get("b")).toBe(`function b(p) { return '{'; }`);
  });

  it("traz as funções das listas, botões e endereços, anonimizadas", () => {
    const pagina = {
      status: 200,
      url: "/Academico/Relatorios/MapaDeNotas/mapa_notas.asp?Inc_Alt=P",
      html: MAPA_NOTAS_REAL,
      scripts: [{ url: "/js/funcoes.js", codigo: FUNCOES_JS }],
    };
    const mapa = mapearPagina(pagina);
    const nomes = mapa.codigo.map((c) => c.nome);
    // chamadas pelas listas, link e botão primeiro; depois as do HTML que montam endereços
    expect(nomes).toEqual(["carrega", "carregaTurma", "handleOferta", "imprimir", "GerarRelatorios", "pesquisaOfertaItens"]);
    expect(nomes).not.toContain("retira_acentos");
    expect(nomes).not.toContain("pesquisaProfessor"); // do arquivo .js, mas nenhuma lista ou botão chama
    const tudo = mapa.codigo.map((c) => c.codigo).join("\n");
    expect(tudo).toContain('"pesquisaOfertaItens.asp?cd_Escola=" + escola + "&nr_AnoLetivo=" + ano');
    expect(tudo).toContain('f.action = "mapa_notas_frame.asp?escola=########"');
    expect(tudo).not.toMatch(/23999999|Joana|busca as ofertas|123\.456/);
    const texto = mapaComoTexto([mapa]);
    expect(texto).toContain("Código das funções (sem comentários, anonimizado):");
    expect(texto).toContain("### GerarRelatorios");
    expect(texto).not.toMatch(/23999999|Joana|Ribeiro|Carlos|Nogueira|123\.456\.789/);
  });
});
