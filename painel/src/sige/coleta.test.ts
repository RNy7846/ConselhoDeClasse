// @vitest-environment happy-dom
import { describe, expect, it } from "vitest";

import type { PaginaSige, PedidoSige } from "./cliente";
import { ErroSige } from "./cliente";
import { ColetaInterrompida, coletarNotas, ehOfertaAee, lerRelatorioNotas, nomearTurma, periodosDoSige, type ProgressoColeta } from "./coleta";
import { CAMINHO_MAPA_NOTAS, type Pedinte } from "./mapaNotas";
import { celula, f64, livro, ole, registro, u16, utf16 } from "./planilhaDeTeste";
import { lerXls } from "./xls";

// ------------------------------------------------------------------ relatório falso, no formato do SIGE

const texto = (l: number, c: number, t: string) => registro(0x0204, [...celula(l, c), ...u16(t.length), 1, ...utf16(t)]);
const numero = (l: number, c: number, n: number) => registro(0x0203, [...celula(l, c), ...f64(n)]);
const ref8 = (l1: number, l2: number, c1: number, c2: number) => [...u16(l1), ...u16(l2), ...u16(c1), ...u16(c2)];

interface Bloco {
  disciplinas: [number, string][]; // coluna, nome
  linhas: (string | number)[][]; // nº, nome e as notas, na ordem das disciplinas
}

/** Relatório como o do SIGE: textos, cabeçalho mesclado, blocos "Alunos / Disciplinas" e o título repetido entre eles. */
function relatorio(blocos: Bloco[], periodo = "1º Período 03/02/2026 - 30/04/2026"): Uint8Array {
  const regs: number[] = [
    ...texto(1, 1, "MAPA DE NOTAS - 2026"),
    ...texto(5, 1, "ESCOLA: 23999999 - EEMTI ESCOLA TESTE"),
    ...texto(6, 1, "OFERTA: 1ª Série| Ensino Médio | Regular | Integral (45h)"),
    ...texto(7, 1, periodo),
  ];
  let l = 10;
  for (const bloco of blocos) {
    regs.push(...texto(l, 1, "Alunos / Disciplinas"));
    for (const [c, nome] of bloco.disciplinas) regs.push(...texto(l, c, nome));
    l++;
    for (const [chamada, nome, ...notas] of bloco.linhas) {
      regs.push(...texto(l, 1, String(chamada)), ...texto(l, 2, String(nome)));
      notas.forEach((n, i) => {
        const coluna = bloco.disciplinas[i]?.[0] ?? 0;
        if (typeof n === "number") regs.push(...numero(l, coluna, n));
        else if (n !== "") regs.push(...texto(l, coluna, n));
      });
      l++;
    }
    regs.push(...texto(l + 1, 1, "MAPA DE NOTAS - 2026")); // título da página seguinte
    l += 3;
  }
  regs.push(...registro(0x00e5, [...u16(2), ...ref8(10, 10, 1, 2), ...ref8(10, 10, 5, 6)]));
  return ole([["Workbook", livro([{ nome: "report name", registros: regs }])]]);
}

const BLOCOS: Bloco[] = [
  {
    disciplinas: [
      [3, "ARTE"],
      [4, "BIOLOGIA"],
      [5, "LÍNGUA PORTUGUESA"],
      [7, "MATEMÁTICA"],
    ],
    linhas: [
      [1, "ANA CLARA SOUSA LIMA", "10.0", "7.5", "6,5", ""],
      [2, "BRUNO HENRIQUE COSTA", "4.0", "-", 8, "9"],
      [3, "CARLA DIAS MOREIRA", "TR", "TR", "TR", "TR"],
    ],
  },
  {
    disciplinas: [
      [3, "REDAÇÃO"],
      [4, "SOCIOLOGIA"],
    ],
    linhas: [
      [1, "ANA CLARA SOUSA LIMA", "9.5", "8.0"],
      [2, "BRUNO HENRIQUE COSTA", "3.5", ""],
      [3, "CARLA DIAS MOREIRA", "TR", "TR"],
    ],
  },
];

describe("relatório do Mapa de Notas", () => {
  it("lê os blocos de disciplinas e junta as notas de cada estudante", () => {
    const r = lerRelatorioNotas(lerXls(relatorio(BLOCOS)));
    expect(r.escola).toBe("EEMTI ESCOLA TESTE");
    expect(r.disciplinas).toEqual(["ARTE", "BIOLOGIA", "LÍNGUA PORTUGUESA", "MATEMÁTICA", "REDAÇÃO", "SOCIOLOGIA"]);
    expect(r.estudantes.map((e) => [e.numero, e.nome, Object.fromEntries(e.notas), [...e.marcas]])).toEqual([
      [1, "ANA CLARA SOUSA LIMA", { ARTE: 10, BIOLOGIA: 7.5, "LÍNGUA PORTUGUESA": 6.5, REDAÇÃO: 9.5, SOCIOLOGIA: 8 }, []],
      [2, "BRUNO HENRIQUE COSTA", { ARTE: 4, "LÍNGUA PORTUGUESA": 8, MATEMÁTICA: 9, REDAÇÃO: 3.5 }, ["-"]],
      [3, "CARLA DIAS MOREIRA", {}, ["TR"]],
    ]);
  });

  it("dá nome às turmas, separa o AEE e lê as datas dos períodos", () => {
    expect(nomearTurma("1ª Série| Ensino Médio | Regular | Integral (45h)", "A")).toEqual({
      nome: "1ª Série A",
      serie: "1ª Série",
      turno: "Integral (45h)",
      curso: null,
    });
    expect(nomearTurma("Integrado 1ª Série| Ensino Médio | Profissional | Técnico em Redes", "B")).toEqual({
      nome: "Integrado 1ª Série B - Técnico em Redes",
      serie: "Integrado 1ª Série",
      turno: null,
      curso: "Técnico em Redes",
    });
    expect(["AEE ESCOLA | AEE | AEE | Manhã", "1ª Série| Ensino Médio | Regular | Integral (45h)"].map(ehOfertaAee)).toEqual([true, false]);

    const periodos = periodosDoSige(
      [
        { valor: "2", texto: "2º Período - 02/05/2026 - 15/07/2026" },
        { valor: "1", texto: "1º Período - 03/02/2026 - 30/04/2026" },
        { valor: "3", texto: "3º Período - 01/08/2026 - 30/09/2026" },
        { valor: "4", texto: "4º Período" },
        { valor: "5", texto: "Recuperação - 01/12/2026 - 20/12/2026" },
        { valor: "0", texto: "Média Anual" },
      ],
      new Date(2026, 4, 2, 10),
    );
    expect(periodos).toEqual([
      { valor: "1", ordem: 1, nome: "1º Período", encerrado: true, iniciado: true },
      { valor: "2", ordem: 2, nome: "2º Período", encerrado: false, iniciado: true },
      { valor: "3", ordem: 3, nome: "3º Período", encerrado: false, iniciado: false },
      { valor: "4", ordem: 4, nome: "4º Período", encerrado: false, iniciado: true },
    ]);
  });
});

// ------------------------------------------------------------------ coleta completa com um SIGE falso

const PAGINA: PaginaSige = {
  status: 200,
  url: CAMINHO_MAPA_NOTAS,
  html: `<html><body onload="onLoad()"><script>function onLoad() { carrega('23999999',2026); }</script>
<form name="frmCadastro"><input type="hidden" name="cd_crede" value="21"><input type="hidden" name="cd_Unidade_Trabalho_Origem" value="518">
<input type="hidden" name="cd_municipio" value=""></form></body></html>`,
};

const opcoes = (campo: string, lista: [string, string][]) =>
  lista.map(([t, v]) => `document.forms[0].${campo}[document.forms[0].${campo}.options.length] = new Option('${t}','${v}');`).join("\n");

const OFERTAS = opcoes("ci_ofertaitem", [
  ["--- Selecione a Oferta ---", ""],
  ["1ª Série| Ensino Médio | Regular | Integral (45h)", "501"],
  ["AEE ESCOLA | AEE | AEE | Manhã", "502"],
  ["2ª Série| Ensino Médio | Regular | Integral (45h)", "503"],
]);
const PERIODOS = opcoes("cd_periodo", [
  ["1º Período - 03/02/2026 - 30/04/2026", "1"],
  ["2º Período - 02/05/2026 - 15/07/2026", "2"],
  ["3º Período - 01/08/2026 - 30/09/2026", "3"],
  ["4º Período - 01/10/2026 - 15/12/2026", "4"],
  ["Recuperação - 16/12/2026 - 22/12/2026", "5"],
  ["Média Anual", "0"],
]);
const TURMAS: Record<string, string> = {
  "501": opcoes("cd_turma", [["A", "9001"], ["B", "9002"]]),
  "503": opcoes("cd_turma", [["A", "9003"]]),
};

function sigeFalso(extra: (p: PedidoSige) => Uint8Array | string | Error | undefined = () => undefined) {
  const pedidos: PedidoSige[] = [];
  const cliente: Pedinte = {
    async pedir(pedido) {
      pedidos.push(pedido);
      const especial = extra(pedido);
      if (especial instanceof Error) throw especial;
      const url = new URL(pedido.caminho, "https://sige.exemplo");
      const nome = url.pathname.split("/").at(-1) ?? "";
      let resposta: Uint8Array | string = especial ?? "";
      if (especial === undefined) {
        if (nome === "pesquisaOfertaItens.asp") resposta = OFERTAS;
        else if (nome === "PesquisaPeriodos.asp") resposta = PERIODOS;
        else if (nome === "PesquisaTurmas.asp") resposta = TURMAS[url.searchParams.get("ci_OfertaItem") ?? ""] ?? "";
        else if (nome === "relatorio.asp") {
          const turma = url.searchParams.get("cd_turma");
          const periodo = Number(url.searchParams.get("cd_periodo"));
          // Turma 9002 sem notas; na 9001, o 2º período tem notas diferentes; na 9003 o SIGE não gera o 2º período.
          if (turma === "9002") resposta = relatorio([{ disciplinas: [[3, "ARTE"]], linhas: [] }]);
          else if (turma === "9003" && periodo === 2) resposta = new Uint8Array(0);
          else resposta = relatorio(periodo === 1 ? BLOCOS : [{ disciplinas: [[3, "ARTE"], [4, "BIOLOGIA"]], linhas: [[1, "ANA CLARA SOUSA LIMA", "8.0", "6.0"], [2, "BRUNO HENRIQUE COSTA", "5.0", "5.5"]] }]);
        }
      }
      const bytes = typeof resposta === "string" ? new TextEncoder().encode(resposta) : resposta;
      const html = typeof resposta === "string" ? resposta : new TextDecoder("windows-1252").decode(resposta);
      return { status: 200, url: pedido.caminho, html, ...(pedido.binario ? { bytes } : {}) };
    },
  };
  return { cliente, pedidos };
}

describe("coleta das notas", () => {
  const hoje = new Date(2026, 6, 20, 9); // 20/07/2026: 1º e 2º períodos iniciados

  it("percorre ofertas, turmas e períodos iniciados e monta dados válidos", async () => {
    const { cliente, pedidos } = sigeFalso();
    const andamento: ProgressoColeta[] = [];
    const parciais: number[] = [];
    const dados = await coletarNotas(cliente, PAGINA, {
      hoje,
      aoAvancar: (p, parcial) => {
        andamento.push(p);
        if (parcial) parciais.push(parcial.turmas.length);
      },
    });

    const caminhos = pedidos.map((p) => decodeURIComponent(p.caminho));
    expect(caminhos.filter((c) => c.includes("PesquisaTurmas")).map((c) => /ci_OfertaItem=(\d+)/.exec(c)?.[1])).toEqual(["501", "503"]); // sem o AEE
    const relatorios = caminhos.filter((c) => c.includes("relatorio.asp")).map((c) => [/cd_turma=(\d+)/.exec(c)?.[1], /cd_periodo=(\d)/.exec(c)?.[1]]);
    expect(relatorios).toEqual([
      ["9001", "1"],
      ["9001", "2"],
      ["9002", "1"],
      ["9002", "2"],
      ["9003", "1"],
      ["9003", "2"],
    ]);
    expect(pedidos.filter((p) => p.caminho.includes("relatorio.asp")).every((p) => p.binario && p.metodo === "GET")).toBe(true);
    expect(pedidos).toHaveLength(2 + 2 + 6);

    expect(dados.origem).toBe("sige");
    expect(dados.escola).toBe("EEMTI ESCOLA TESTE");
    expect(dados.anoLetivo).toBe(2026);
    expect(dados.periodos.map((p) => [p.ordem, p.nome, p.encerrado])).toEqual([
      [1, "1º Período", true],
      [2, "2º Período", true],
      [3, "3º Período", false],
      [4, "4º Período", false],
    ]);
    expect(dados.turmas.map((t) => [t.codigo, t.nome, t.turno, t.alunos.length])).toEqual([
      ["9001", "1ª Série A", "Integral (45h)", 3],
      ["9003", "2ª Série A", "Integral (45h)", 3],
    ]);

    const [a] = dados.turmas;
    expect(a?.disciplinas.map((d) => d.nome)).toEqual(["ARTE", "BIOLOGIA", "LÍNGUA PORTUGUESA", "MATEMÁTICA", "REDAÇÃO", "SOCIOLOGIA"]);
    expect(a?.alunos.map((x) => [x.matricula, x.numeroChamada, x.ativo, x.situacao])).toEqual([
      ["9001-001", 1, true, "Ativa"],
      ["9001-002", 2, true, "Ativa"],
      ["9001-003", 3, false, "TR"],
    ]);
    const notasAna = a?.registros.filter((r) => r.matricula === "9001-001").map((r) => [r.disciplina, r.periodo, r.nota]);
    expect(notasAna).toEqual([
      ["ARTE", 1, 10],
      ["BIOLOGIA", 1, 7.5],
      ["LINGUA PORTUGUESA", 1, 6.5],
      ["REDACAO", 1, 9.5],
      ["SOCIOLOGIA", 1, 8],
      ["ARTE", 2, 8],
      ["BIOLOGIA", 2, 6],
    ]);
    expect(a?.registros.every((r) => r.faltas === 0 && r.aulasDadas === null)).toBe(true);
    expect(a?.avisos).toEqual([
      "O Mapa de Notas do SIGE não traz faltas nem aulas dadas: a frequência desta turma fica em branco.",
      "No lugar de algumas notas o SIGE mostra: -. Elas contam como nota não lançada.",
    ]);
    expect(dados.turmas[1]?.avisos[0]).toBe("2º Período: o SIGE não gerou o relatório.");

    expect(parciais).toEqual([1, 2]);
    expect(andamento.at(-1)).toMatchObject({ feitos: 10, total: 10, turmasLidas: 3, totalTurmas: 3 });
  });

  it("para no pedido seguinte quando o usuário sai", async () => {
    const { cliente, pedidos } = sigeFalso();
    let permitidos = 5;
    const coleta = coletarNotas(cliente, PAGINA, { hoje, ativa: () => permitidos-- > 0 });
    await expect(coleta).rejects.toBeInstanceOf(ColetaInterrompida);
    expect(pedidos.length).toBeLessThan(6);
  });

  it("avisa quando a sessão do SIGE expira no meio", async () => {
    const login = `<form action="/login.asp"><input type="password" name="nm_Senha"></form>`;
    const { cliente } = sigeFalso((p) => (p.caminho.includes("cd_periodo=2") ? login : undefined));
    await expect(coletarNotas(cliente, PAGINA, { hoje })).rejects.toMatchObject({ codigo: "sessao_expirada" });
    expect(new ErroSige("sessao_expirada", "x")).toBeInstanceOf(Error);
  });

  it("registra no aviso da turma um relatório que falhou e segue com as outras", async () => {
    const { cliente } = sigeFalso((p) => (p.caminho.includes("cd_turma=9001") && p.caminho.includes("cd_periodo=2") ? new Error("O SIGE demorou demais.") : undefined));
    const dados = await coletarNotas(cliente, PAGINA, { hoje });
    expect(dados.turmas[0]?.avisos[0]).toBe("2º Período: não consegui ler o relatório (O SIGE demorou demais.).");
    expect(dados.turmas).toHaveLength(2);
  });

  it("explica quando nenhuma turma tem notas", async () => {
    const { cliente } = sigeFalso((p) => (p.caminho.includes("relatorio.asp") ? new Uint8Array(0) : undefined));
    await expect(coletarNotas(cliente, PAGINA, { hoje })).rejects.toThrow(/nenhuma tinha notas/);
  });
});
