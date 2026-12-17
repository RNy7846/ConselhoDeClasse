import type { Semaforo } from "../analise/motor";

const nf1 = new Intl.NumberFormat("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const nf0 = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 0 });

/** Nota com uma casa decimal ("—" quando ausente). */
export function nota(valor: number | null | undefined): string {
  return valor === null || valor === undefined || Number.isNaN(valor) ? "—" : nf1.format(valor);
}

/** Percentual com uma casa ou inteiro. */
export function pct(valor: number | null | undefined, casas: 0 | 1 = 1): string {
  if (valor === null || valor === undefined || Number.isNaN(valor)) return "—";
  return `${casas === 1 ? nf1.format(valor) : nf0.format(valor)}%`;
}

export function inteiro(valor: number | null | undefined): string {
  return valor === null || valor === undefined ? "—" : nf0.format(valor);
}

/** Variação com sinal: "+1,2" / "−0,8" (sinal de menos tipográfico). */
export function variacao(valor: number | null | undefined, sufixo = ""): string {
  if (valor === null || valor === undefined) return "—";
  const s = nf1.format(Math.abs(valor));
  return `${valor > 0 ? "+" : valor < 0 ? "−" : ""}${s}${sufixo}`;
}

export function dataHora(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "—" : d.toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" });
}

export const ROTULO_SEMAFORO: Record<Semaforo, string> = {
  vermelho: "Precisa de apoio",
  amarelo: "Em atenção",
  verde: "No caminho certo",
  sem_dados: "Sem dados",
};
