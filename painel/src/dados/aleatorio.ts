// Gerador pseudoaleatório com semente (para o modo exemplo ser sempre igual).
// Semente textual → hash xmur3 → gerador mulberry32.

function hashTexto(texto: string): number {
  let h = 1779033703 ^ texto.length;
  for (let i = 0; i < texto.length; i++) {
    h = Math.imul(h ^ texto.charCodeAt(i), 3432918353);
    h = (h << 13) | (h >>> 19);
  }
  h = Math.imul(h ^ (h >>> 16), 2246822507);
  h = Math.imul(h ^ (h >>> 13), 3266489909);
  return (h ^ (h >>> 16)) >>> 0;
}

export class Aleatorio {
  private estado: number;

  constructor(semente: string) {
    this.estado = hashTexto(semente);
  }

  /** Número em [0, 1). */
  proximo(): number {
    this.estado = (this.estado + 0x6d2b79f5) | 0;
    let t = this.estado;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  uniforme(a: number, b: number): number {
    return a + (b - a) * this.proximo();
  }

  /** Inteiro em [a, b], incluindo os extremos. */
  inteiro(a: number, b: number): number {
    return a + Math.floor(this.proximo() * (b - a + 1));
  }

  escolher<T>(lista: readonly T[]): T {
    if (!lista.length) throw new Error("Lista vazia");
    return lista[Math.floor(this.proximo() * lista.length)] as T;
  }

  embaralhar<T>(lista: T[]): T[] {
    for (let i = lista.length - 1; i > 0; i--) {
      const j = Math.floor(this.proximo() * (i + 1));
      [lista[i], lista[j]] = [lista[j] as T, lista[i] as T];
    }
    return lista;
  }

  amostra<T>(lista: readonly T[], k: number): T[] {
    return this.embaralhar([...lista]).slice(0, k);
  }

  /** Normal (Box–Muller). */
  gauss(media = 0, desvio = 1): number {
    const u = 1 - this.proximo();
    const v = this.proximo();
    return media + desvio * Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
  }
}
