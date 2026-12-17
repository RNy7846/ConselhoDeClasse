import { describe, expect, it } from "vitest";

import { montarUrl } from "../api/cliente";
import { corDivergente, corSequencial, tintaSobre } from "./cores";
import { comparar, data, gerarSenha, nota, pct, variacao } from "./formato";

describe("formatação", () => {
  it("usa vírgula decimal e travessão para ausentes", () => {
    expect(nota(6)).toBe("6,0");
    expect(nota(5.95)).toBe("6,0");
    expect(nota(null)).toBe("—");
    expect(pct(74.96)).toBe("75,0%");
    expect(pct(80, 0)).toBe("80%");
    expect(pct(undefined)).toBe("—");
  });

  it("mostra variação com sinal", () => {
    expect(variacao(1.24)).toBe("+1,2");
    expect(variacao(-0.6, " p.p.")).toBe("−0,6 p.p.");
    expect(variacao(0)).toBe("±0,0");
  });

  it("formata datas ISO sem fuso", () => {
    expect(data("2026-10-05")).toBe("05/10/2026");
    expect(data(null)).toBe("—");
  });

  it("ordena com nulos ao final e nomes em pt-BR", () => {
    const valores = [3, null, 1, 2].sort(comparar);
    expect(valores).toEqual([1, 2, 3, null]);
    expect(["Érica", "Ana", "Bruno"].sort(comparar)).toEqual(["Ana", "Bruno", "Érica"]);
  });

  it("gera senha que cumpre a política (10+ caracteres, letra e dígito)", () => {
    const s = gerarSenha();
    expect(s.length).toBeGreaterThanOrEqual(10);
    expect(s).toMatch(/[A-Za-z]/);
    expect(s).toMatch(/\d/);
  });
});

describe("cores", () => {
  it("escala divergente: cinza no centro, vermelho abaixo e azul acima", () => {
    expect(corDivergente(6.1, 6)).toBe("#efefef");
    expect(corDivergente(3, 6)).toBe("#a12a2b");
    expect(corDivergente(9.5, 6)).toBe("#1757ac");
    expect(corDivergente(null, 6)).toBeNull();
  });

  it("escala sequencial vai do claro ao escuro", () => {
    expect(corSequencial(0)).toBe("#cce3fd");
    expect(corSequencial(100)).toBe("#0e3d7e");
  });

  it("escolhe tinta legível sobre o fundo", () => {
    expect(tintaSobre("#0e3d7e")).toBe("#ffffff");
    expect(tintaSobre("#cce3fd")).toBe("#191919");
  });
});

describe("montarUrl", () => {
  it("repete chaves de listas e ignora valores vazios", () => {
    expect(montarUrl("/encaminhamentos", { status: ["pendente", "em_andamento"], turma_id: undefined, x: "" })).toBe(
      "/api/encaminhamentos?status=pendente&status=em_andamento",
    );
  });
});
