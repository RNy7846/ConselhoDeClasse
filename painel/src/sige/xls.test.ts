import { describe, expect, it } from "vitest";
import { celula, f64, latin1, livro, ole, registro, u16, u32, utf16 } from "./planilhaDeTeste";
import { ErroXls, fluxosOle, lerXls, nomeColuna, numeroRk } from "./xls";

// Tabela de textos com 3 textos; o 3º começa com caracteres de 1 byte e continua, no CONTINUE, com 2 bytes.
const SST = [
  [
    ...u32(5),
    ...u32(3),
    ...[...u16(5), 0, ...latin1("Aluno")],
    ...[...u16(10), 1, ...utf16("ARTE — 1ºP")],
    ...[...u16(9), 0, ...latin1("LÍNGUA")],
  ],
  [1, ...utf16(" PØ")],
];

const MAPA = [
  ...registro(0x00fd, [...celula(0, 0), ...u32(0)]), // LABELSST "Aluno"
  ...registro(0x00fd, [...celula(0, 1), ...u32(1)]),
  ...registro(0x00fd, [...celula(0, 2), ...u32(2)]),
  ...registro(0x0204, [...celula(1, 0), ...u16(3), 0, ...latin1("ANA")]), // LABEL
  ...registro(0x0203, [...celula(1, 1), ...f64(6.7)]), // NUMBER
  ...registro(0x027e, [...celula(1, 2), ...u32(0x401e0000)]), // RK 7,5
  ...registro(0x00bd, [...u16(2), ...u16(0), ...u16(15), ...u32((850 << 2) | 3), ...u16(15), ...u32((-3 << 2) | 2), ...u16(15), ...u32(0x3ff00000), ...u16(2)]), // MULRK
  ...registro(0x0006, [...celula(3, 0), ...f64(8.25), ...u16(0), ...u32(0)]), // fórmula com número
  ...registro(0x0006, [...celula(3, 1), 0, 0, 0, 0, 0, 0, ...u16(0xffff), ...u16(0), ...u32(0)]), // fórmula com texto
  ...registro(0x0207, [...u16(8), 0, ...latin1("APROVADO")]), // STRING
  ...registro(0x0205, [...celula(3, 2), 1, 0]), // BOOLERR verdadeiro
  ...registro(0x0205, [...celula(3, 3), 7, 1]), // BOOLERR com erro (#DIV/0!)
  ...registro(0x00e5, [...u16(2), ...u16(0), ...u16(0), ...u16(1), ...u16(2), ...u16(5), ...u16(6), ...u16(0), ...u16(3)]),
];

describe("leitor de .xls", () => {
  it("lê textos compartilhados, números, fórmulas e mesclas", () => {
    const wb = livro([{ nome: "Mapa", registros: MAPA }], SST);
    const enchimento = new Uint8Array(5000 - wb.length); // passa de 4096: vai para setores normais
    const arquivo = ole([["Workbook", new Uint8Array([...wb, ...enchimento])]]);
    const [aba, ...outras] = lerXls(arquivo);
    expect(outras).toEqual([]);
    expect(aba?.nome).toBe("Mapa");
    expect(aba?.linhas).toEqual([
      ["Aluno", "ARTE — 1ºP", "LÍNGUA PØ"],
      ["ANA", 6.7, 7.5],
      [8.5, -3, 1],
      [8.25, "APROVADO", true, null],
    ]);
    expect(aba?.mesclas).toEqual([
      { linha1: 0, linha2: 0, coluna1: 1, coluna2: 2 },
      { linha1: 5, linha2: 6, coluna1: 0, coluna2: 3 },
    ]);
  });

  it("lê um Workbook pequeno guardado no mini fluxo e mais de uma aba", () => {
    const wb = livro(
      [
        { nome: "Notas", registros: registro(0x027e, [...celula(0, 0), ...u32((10 << 2) | 2)]) },
        { nome: "Faltas", registros: registro(0x0204, [...celula(2, 1), ...u16(2), 1, ...utf16("ok")]) },
      ],
      [],
    );
    expect(wb.length).toBeLessThan(4096);
    const abas = lerXls(ole([["Workbook", wb], ["\u0005SummaryInformation", new Uint8Array(200)]]));
    expect(abas.map((a) => a.nome)).toEqual(["Notas", "Faltas"]);
    expect(abas[0]?.linhas).toEqual([[10]]);
    expect(abas[1]?.linhas).toEqual([[], [], [null, "ok"]]);
    expect([...fluxosOle(ole([["Workbook", wb]])).keys()]).toEqual(["Workbook"]);
  });

  it("recusa arquivos que não servem", () => {
    expect(() => lerXls(new TextEncoder().encode("<html>não é planilha</html>".padEnd(600)))).toThrow(ErroXls);
    expect(() => lerXls(ole([["Book", livro([])]]))).toThrow(/Excel 95/);
    expect(() => lerXls(ole([["Workbook", livro([], [], registro(0x002f, [0, 0]))]]))).toThrow(/protegida por senha/);
    const comLaco = ole([["Workbook", new Uint8Array(5000)]]);
    new DataView(comLaco.buffer).setUint32(512 + 4 * 4, 3, true); // setor 4 aponta para o 3: cadeia em laço
    expect(() => lerXls(comLaco)).toThrow(/corrompido/);
    expect(() => lerXls(ole([["Workbook", livro([{ nome: "X", registros: [] }])]]).subarray(0, 700))).toThrow(ErroXls);
  });

  it("converte números compactos (RK) e nomes de coluna", () => {
    expect(numeroRk(0x401e0000)).toBe(7.5);
    expect(numeroRk((750 << 2) | 3)).toBe(7.5);
    expect(numeroRk((-12 << 2) | 2)).toBe(-12);
    expect(numeroRk(0x3ff00001)).toBe(0.01);
    expect([0, 25, 26, 51, 52, 701, 702].map(nomeColuna)).toEqual(["A", "Z", "AA", "AZ", "BA", "ZZ", "AAA"]);
  });
});
