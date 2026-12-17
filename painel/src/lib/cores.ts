// Escalas de dados (referência do método de dataviz):
// - status (semáforo): bom/alerta/crítico, sempre com ícone + rótulo;
// - sequencial: um único matiz (azul), claro → escuro, para magnitude (% abaixo da média);
// - divergente: azul ↔ vermelho com ponto médio cinza neutro, centrado na média mínima.

import type { Semaforo } from "../analise/motor";

export const STATUS = {
  verde: { cor: "#0aac23", texto: "#006c10", fundo: "#e6f6e9" },
  amarelo: { cor: "#fbb315", texto: "#7a5200", fundo: "#fff5dc" },
  vermelho: { cor: "#dc3c3d", texto: "#a8201f", fundo: "#fdeaea" },
  sem_dados: { cor: "#8a8a8a", texto: "#5c5c5c", fundo: "#f0f0f0" },
} as const satisfies Record<Semaforo, { cor: string; texto: string; fundo: string }>;

export const SERIE = {
  principal: "#257de0",
  referencia: "#8a8a8a",
  grade: "#e7e7e7",
  eixo: "#c2c2c2",
  tinta: "#191919",
  tinta2: "#5c5c5c",
  superficie: "#ffffff",
};

const SEQUENCIAL = [
  "#cce3fd",
  "#b6d5f8",
  "#9dc8f7",
  "#84b9f3",
  "#6aabf1",
  "#519ced",
  "#338ced",
  "#257de0",
  "#2370cd",
  "#1b64be",
  "#1757ac",
  "#0f4a96",
  "#0e3d7e",
];
const AZUIS = ["#cce3fd", "#9dc8f7", "#6aabf1", "#338ced", "#2370cd", "#1757ac"];
const VERMELHOS = ["#fbd5d5", "#f5a9a9", "#ef7d7d", "#e45556", "#c93a3b", "#a12a2b"];
const NEUTRO = "#efefef";

function hexParaRgb(hex: string): [number, number, number] {
  const n = Number.parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/** Cor do texto sobre um fundo: branco nos tons escuros, tinta nos claros. */
export function tintaSobre(fundo: string): string {
  const [r, g, b] = hexParaRgb(fundo).map((c) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  const luminancia = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return luminancia > 0.36 ? "#191919" : "#ffffff";
}

function limitar(v: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, v));
}

/** Escala sequencial 0–100 (ex.: % de alunos abaixo da média). */
export function corSequencial(valor: number | null, maximo = 100): string | null {
  if (valor === null) return null;
  const t = limitar(valor / maximo, 0, 1);
  return SEQUENCIAL[Math.round(t * (SEQUENCIAL.length - 1))] ?? null;
}

/**
 * Escala divergente centrada na média mínima: vermelho abaixo, azul acima, cinza no centro.
 * `amplitude` = distância (em pontos) até o tom mais intenso de cada braço.
 */
export function corDivergente(valor: number | null, centro: number, amplitude = 3): string | null {
  if (valor === null) return null;
  const delta = valor - centro;
  if (Math.abs(delta) < 0.25) return NEUTRO;
  const braco = delta < 0 ? VERMELHOS : AZUIS;
  const t = limitar(Math.abs(delta) / amplitude, 0, 1);
  return braco[Math.max(0, Math.ceil(t * braco.length) - 1)] ?? null;
}

export const GRAVIDADE: Record<Semaforo, number> = { vermelho: 3, amarelo: 2, verde: 1, sem_dados: 0 };
