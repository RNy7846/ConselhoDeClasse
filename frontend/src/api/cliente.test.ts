import { describe, expect, it } from "vitest";
import { nomeDoAnexo } from "./cliente";

describe("nomeDoAnexo", () => {
  it("lê o filename simples enviado pela API", () => {
    expect(nomeDoAnexo('attachment; filename="dossie_1o-ano-a_2026-12-16.pdf"', "x")).toBe(
      "dossie_1o-ano-a_2026-12-16.pdf",
    );
    expect(nomeDoAnexo("attachment; filename=turma.csv", "x")).toBe("turma.csv");
  });

  it("prefere filename* (UTF-8) quando presente", () => {
    const valor = "attachment; filename=\"ficha.pdf\"; filename*=UTF-8''ficha_Jo%C3%A3o.pdf";
    expect(nomeDoAnexo(valor, "x")).toBe("ficha_João.pdf");
  });

  it("usa o padrão sem cabeçalho ou com codificação inválida", () => {
    expect(nomeDoAnexo(null, "documento")).toBe("documento");
    expect(nomeDoAnexo("inline", "documento")).toBe("documento");
    expect(nomeDoAnexo("attachment; filename*=UTF-8''%E0%A4%A; filename=\"a.pdf\"", "x")).toBe("a.pdf");
  });
});
