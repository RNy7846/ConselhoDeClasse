/**
 * Leitor de planilhas do Excel 97-2003 (.xls), o formato em que o SIGE entrega o Mapa de Notas.
 *
 * O arquivo é um contêiner OLE2 (Compound File Binary); dentro dele, o fluxo "Workbook" guarda
 * registros BIFF8. Aqui se leem só as abas, os textos, os números e as células mescladas.
 * Fórmulas valem pelo último resultado salvo; formatos, estilos e gráficos são ignorados.
 * Nada de código do arquivo é executado: são só bytes lidos com limites e checagens.
 */

export type Celula = string | number | boolean | null;

export interface Mescla {
  linha1: number;
  linha2: number;
  coluna1: number;
  coluna2: number;
}

export interface Aba {
  nome: string;
  linhas: Celula[][]; // linhas[l][c], a partir de 0; células vazias são null
  mesclas: Mescla[];
}

export class ErroXls extends Error {}

const LIMITE_LINHAS = 5000;
const LIMITE_COLUNAS = 256;
const LIMITE_ABAS = 50;
const LIMITE_MESCLAS = 5000;

const ASSINATURA_OLE = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1];
const FIM = 0xfffffffa; // de 0xFFFFFFFA em diante são marcadores (fim de cadeia, livre, setor de FAT…)

const corrompido = () => new ErroXls("O arquivo do Excel está corrompido ou incompleto.");

export function ehXls(bytes: Uint8Array): boolean {
  return ASSINATURA_OLE.every((b, i) => bytes[i] === b);
}

// ------------------------------------------------------------------ contêiner OLE2

/** Fluxos do arquivo OLE2, pelo nome ("Workbook", "SummaryInformation"…). */
export function fluxosOle(bytes: Uint8Array): Map<string, Uint8Array> {
  if (bytes.length < 512 || !ehXls(bytes)) throw new ErroXls("O arquivo não é uma planilha do Excel 97-2003.");
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const tamSetor = 2 ** v.getUint16(30, true);
  const tamMini = 2 ** v.getUint16(32, true);
  if ((tamSetor !== 512 && tamSetor !== 4096) || tamMini !== 64) throw corrompido();
  const totalSetores = Math.ceil((bytes.length - tamSetor) / tamSetor);

  const setor = (n: number): Uint8Array => {
    if (n >= totalSetores) throw corrompido();
    const inicio = (n + 1) * tamSetor;
    const fatia = bytes.subarray(inicio, inicio + tamSetor);
    if (fatia.length === tamSetor) return fatia;
    const completo = new Uint8Array(tamSetor); // último setor cortado: completa com zeros
    completo.set(fatia);
    return completo;
  };
  const u32 = (s: Uint8Array, p: number) => new DataView(s.buffer, s.byteOffset, s.byteLength).getUint32(p, true);

  // Tabela de alocação (FAT): os setores dela vêm da DIFAT (109 no cabeçalho, o resto em cadeia).
  const setoresFat: number[] = [];
  for (let i = 0; i < 109; i++) {
    const s = v.getUint32(76 + i * 4, true);
    if (s < FIM) setoresFat.push(s);
  }
  let difat = v.getUint32(68, true);
  const porDifat = tamSetor / 4 - 1;
  for (let k = 0, n = v.getUint32(72, true); k < n && difat < FIM; k++) {
    const s = setor(difat);
    for (let i = 0; i < porDifat; i++) {
      const f = u32(s, i * 4);
      if (f < FIM) setoresFat.push(f);
    }
    difat = u32(s, porDifat * 4);
  }
  if (!setoresFat.length || setoresFat.length > totalSetores) throw corrompido();
  const porSetor = tamSetor / 4;
  const fat = new Uint32Array(setoresFat.length * porSetor);
  setoresFat.forEach((f, i) => {
    const s = setor(f);
    for (let k = 0; k < porSetor; k++) fat[i * porSetor + k] = u32(s, k * 4);
  });

  const cadeia = (inicio: number, tabela: Uint32Array): number[] => {
    const lista: number[] = [];
    const vistos = new Set<number>();
    for (let s = inicio; s < FIM; s = tabela[s] ?? FIM) {
      if (vistos.has(s) || s >= tabela.length) throw corrompido();
      vistos.add(s);
      lista.push(s);
    }
    return lista;
  };
  const lerCadeia = (inicio: number, tamanho: number): Uint8Array => {
    const lista = cadeia(inicio, fat);
    if (lista.length * tamSetor < tamanho) throw corrompido();
    const saida = new Uint8Array(lista.length * tamSetor);
    lista.forEach((s, i) => saida.set(setor(s), i * tamSetor));
    return saida.subarray(0, tamanho);
  };

  const diretorio = lerCadeia(v.getUint32(48, true), cadeia(v.getUint32(48, true), fat).length * tamSetor);
  const dv = new DataView(diretorio.buffer, diretorio.byteOffset, diretorio.byteLength);
  interface Entrada {
    nome: string;
    tipo: number;
    inicio: number;
    tamanho: number;
  }
  const entradas: Entrada[] = [];
  for (let p = 0; p + 128 <= diretorio.length; p += 128) {
    const tipo = diretorio[p + 66] ?? 0;
    const bytesNome = dv.getUint16(p + 64, true);
    if (tipo === 0 || bytesNome < 2 || bytesNome > 64) continue;
    let nome = "";
    for (let i = 0; i < bytesNome / 2 - 1; i++) nome += String.fromCharCode(dv.getUint16(p + i * 2, true));
    entradas.push({ nome, tipo, inicio: dv.getUint32(p + 116, true), tamanho: dv.getUint32(p + 120, true) });
  }

  // Fluxos pequenos (abaixo do corte, em geral 4096 bytes) ficam no "mini fluxo" da raiz, em blocos de 64.
  const raiz = entradas.find((e) => e.tipo === 5);
  const corte = v.getUint32(56, true);
  let miniFluxo: Uint8Array | null = null;
  let miniFat: Uint32Array | null = null;
  const lerMini = (inicio: number, tamanho: number): Uint8Array => {
    if (!raiz) throw corrompido();
    miniFluxo ??= lerCadeia(raiz.inicio, raiz.tamanho);
    if (!miniFat) {
      const inicioMiniFat = v.getUint32(60, true);
      const bruto = inicioMiniFat < FIM ? lerCadeia(inicioMiniFat, cadeia(inicioMiniFat, fat).length * tamSetor) : new Uint8Array(0);
      const bv = new DataView(bruto.buffer, bruto.byteOffset, bruto.byteLength);
      miniFat = new Uint32Array(Math.floor(bruto.length / 4)).map((_, i) => bv.getUint32(i * 4, true));
    }
    const lista = cadeia(inicio, miniFat);
    if (lista.length * tamMini < tamanho) throw corrompido();
    const saida = new Uint8Array(lista.length * tamMini);
    lista.forEach((s, i) => {
      const bloco = miniFluxo!.subarray(s * tamMini, (s + 1) * tamMini);
      if (bloco.length !== tamMini) throw corrompido();
      saida.set(bloco, i * tamMini);
    });
    return saida.subarray(0, tamanho);
  };

  const fluxos = new Map<string, Uint8Array>();
  for (const e of entradas) {
    if (e.tipo !== 2 || fluxos.has(e.nome)) continue;
    if (e.tamanho > bytes.length) throw corrompido();
    fluxos.set(e.nome, e.tamanho < corte ? lerMini(e.inicio, e.tamanho) : lerCadeia(e.inicio, e.tamanho));
  }
  return fluxos;
}

// ------------------------------------------------------------------ registros BIFF8

const BOF = 0x0809;
const EOF = 0x000a;
const BOUNDSHEET = 0x0085;
const SST = 0x00fc;
const CONTINUE = 0x003c;
const FILEPASS = 0x002f;
const LABELSST = 0x00fd;
const LABEL = 0x0204;
const NUMBER = 0x0203;
const RK = 0x027e;
const MULRK = 0x00bd;
const FORMULA = 0x0006;
const STRING = 0x0207;
const BOOLERR = 0x0205;
const MERGEDCELLS = 0x00e5;

interface Registro {
  tipo: number;
  dados: Uint8Array;
}

function* registros(fluxo: Uint8Array, inicio: number): Generator<Registro> {
  let p = inicio;
  while (p + 4 <= fluxo.length) {
    const tipo = (fluxo[p] ?? 0) | ((fluxo[p + 1] ?? 0) << 8);
    const tamanho = (fluxo[p + 2] ?? 0) | ((fluxo[p + 3] ?? 0) << 8);
    if (p + 4 + tamanho > fluxo.length) throw corrompido();
    yield { tipo, dados: fluxo.subarray(p + 4, p + 4 + tamanho) };
    p += 4 + tamanho;
  }
}

const visao = (d: Uint8Array) => new DataView(d.buffer, d.byteOffset, d.byteLength);

/** Caracteres de 1 byte (os 256 primeiros do Unicode) ou de 2 bytes (UTF-16LE). */
function decodificarCaracteres(d: Uint8Array, quantos: number, largos: boolean): string {
  const partes: string[] = [];
  const passo = 4096;
  for (let i = 0; i < quantos; i += passo) {
    const fim = Math.min(quantos, i + passo);
    const codigos: number[] = [];
    for (let k = i; k < fim; k++) codigos.push(largos ? (d[k * 2] ?? 0) | ((d[k * 2 + 1] ?? 0) << 8) : (d[k] ?? 0));
    partes.push(String.fromCharCode(...codigos));
  }
  return partes.join("");
}

/** Texto curto dentro de um registro: tamanho (1 ou 2 bytes), opções e caracteres. */
function textoDoRegistro(d: Uint8Array, p: number, tamanhoEmByte: boolean): string {
  const quantos = tamanhoEmByte ? (d[p] ?? 0) : visao(d).getUint16(p, true);
  const opcoes = d[p + (tamanhoEmByte ? 1 : 2)] ?? 0;
  const inicio = p + (tamanhoEmByte ? 2 : 3);
  const largos = (opcoes & 1) === 1;
  const disponivel = Math.floor((d.length - inicio) / (largos ? 2 : 1));
  return decodificarCaracteres(d.subarray(inicio), Math.min(quantos, disponivel), largos);
}

/**
 * Leitor da tabela de textos compartilhados (SST), que continua em registros CONTINUE.
 * Quando os caracteres de um texto passam para o registro seguinte, ele começa com um byte
 * que diz se os caracteres dali em diante têm 1 ou 2 bytes.
 */
class LeitorSegmentos {
  #segmentos: Uint8Array[];
  #i = 0;
  #p = 0;

  constructor(segmentos: Uint8Array[]) {
    this.#segmentos = segmentos;
  }

  #atual(): Uint8Array {
    while (this.#i < this.#segmentos.length && this.#p >= (this.#segmentos[this.#i]?.length ?? 0)) {
      this.#i++;
      this.#p = 0;
    }
    const s = this.#segmentos[this.#i];
    if (!s) throw corrompido();
    return s;
  }

  u8(): number {
    const s = this.#atual();
    return s[this.#p++] ?? 0;
  }

  u16(): number {
    return this.u8() | (this.u8() << 8);
  }

  u32(): number {
    return (this.u16() | (this.u16() << 16)) >>> 0;
  }

  pular(n: number): void {
    let falta = n;
    while (falta > 0) {
      const s = this.#atual();
      const k = Math.min(falta, s.length - this.#p);
      this.#p += k;
      falta -= k;
    }
  }

  caracteres(quantos: number, largos: boolean): string {
    const partes: string[] = [];
    let falta = quantos;
    let largo = largos;
    while (falta > 0) {
      let s = this.#segmentos[this.#i];
      if (!s || this.#p >= s.length) {
        this.#i++;
        this.#p = 0;
        s = this.#segmentos[this.#i];
        if (!s || !s.length) throw corrompido();
        largo = ((s[this.#p++] ?? 0) & 1) === 1;
      }
      const tamanho = largo ? 2 : 1;
      const k = Math.min(falta, Math.floor((s.length - this.#p) / tamanho));
      if (k <= 0) throw corrompido();
      partes.push(decodificarCaracteres(s.subarray(this.#p), k, largo));
      this.#p += k * tamanho;
      falta -= k;
    }
    return partes.join("");
  }
}

function lerSst(segmentos: Uint8Array[]): string[] {
  const primeiro = segmentos[0];
  if (!primeiro || primeiro.length < 8) return [];
  const leitor = new LeitorSegmentos([primeiro.subarray(8), ...segmentos.slice(1)]);
  const unicos = visao(primeiro).getUint32(4, true);
  const textos: string[] = [];
  for (let i = 0; i < unicos; i++) {
    const quantos = leitor.u16();
    const opcoes = leitor.u8();
    const execucoes = opcoes & 0x08 ? leitor.u16() : 0;
    const extra = opcoes & 0x04 ? leitor.u32() : 0;
    textos.push(leitor.caracteres(quantos, (opcoes & 1) === 1));
    leitor.pular(execucoes * 4 + extra);
  }
  return textos;
}

/** Número compacto (RK): inteiro de 30 bits ou os 30 bits mais altos de um double; às vezes ×100. */
export function numeroRk(rk: number): number {
  let n: number;
  if (rk & 2) {
    n = (rk | 0) >> 2;
  } else {
    const d = new DataView(new ArrayBuffer(8));
    d.setUint32(0, (rk & 0xfffffffc) >>> 0, false);
    n = d.getFloat64(0, false);
  }
  return rk & 1 ? n / 100 : n;
}

/** Abas de uma planilha .xls, com o conteúdo de cada célula. */
export function lerXls(bytes: Uint8Array): Aba[] {
  const fluxos = fluxosOle(bytes);
  const livro = fluxos.get("Workbook") ?? fluxos.get("Book");
  if (!livro) throw new ErroXls("A planilha não tem o fluxo Workbook.");
  if (!fluxos.has("Workbook")) throw new ErroXls("A planilha está no formato do Excel 95, que o painel não lê.");

  const globais = registros(livro, 0);
  const bof = globais.next().value;
  if (!bof || bof.tipo !== BOF || visao(bof.dados).getUint16(0, true) !== 0x0600) {
    throw new ErroXls("A planilha não está no formato do Excel 97-2003 (BIFF8).");
  }

  const folhas: { nome: string; posicao: number }[] = [];
  const segmentosSst: Uint8Array[] = [];
  let anterior = 0;
  for (const r of globais) {
    if (r.tipo === EOF) break;
    if (r.tipo === FILEPASS) throw new ErroXls("A planilha está protegida por senha.");
    if (r.tipo === BOUNDSHEET && r.dados.length >= 8 && r.dados[5] === 0 && folhas.length < LIMITE_ABAS) {
      folhas.push({ posicao: visao(r.dados).getUint32(0, true), nome: textoDoRegistro(r.dados, 6, true) });
    }
    if (r.tipo === SST) segmentosSst.push(r.dados);
    else if (r.tipo === CONTINUE && anterior === SST) segmentosSst.push(r.dados);
    if (r.tipo !== CONTINUE) anterior = r.tipo;
  }
  const textos = lerSst(segmentosSst);

  return folhas.map(({ nome, posicao }) => {
    const linhas: Celula[][] = [];
    const mesclas: Mescla[] = [];
    const por = (linha: number, coluna: number, valor: Celula) => {
      if (linha >= LIMITE_LINHAS || coluna >= LIMITE_COLUNAS) return;
      const l = (linhas[linha] ??= []);
      l[coluna] = valor;
    };
    let formulaTexto: [number, number] | null = null;
    const rs = registros(livro, posicao);
    const inicio = rs.next().value;
    if (!inicio || inicio.tipo !== BOF) throw corrompido();
    for (const { tipo, dados: d } of rs) {
      if (tipo === EOF) break;
      if (d.length < 6 && tipo !== STRING && tipo !== MERGEDCELLS) continue;
      const v = visao(d);
      const linha = d.length >= 2 ? v.getUint16(0, true) : 0;
      const coluna = d.length >= 4 ? v.getUint16(2, true) : 0;
      if (tipo === LABELSST && d.length >= 10) por(linha, coluna, textos[v.getUint32(6, true)] ?? "");
      else if (tipo === LABEL && d.length >= 9) por(linha, coluna, textoDoRegistro(d, 6, false));
      else if (tipo === NUMBER && d.length >= 14) por(linha, coluna, v.getFloat64(6, true));
      else if (tipo === RK && d.length >= 10) por(linha, coluna, numeroRk(v.getUint32(6, true)));
      else if (tipo === MULRK) {
        const quantos = Math.floor((d.length - 6) / 6);
        for (let i = 0; i < quantos; i++) por(linha, coluna + i, numeroRk(v.getUint32(6 + i * 6, true)));
      } else if (tipo === FORMULA && d.length >= 14) {
        if (v.getUint16(12, true) !== 0xffff) por(linha, coluna, v.getFloat64(6, true));
        else if (d[6] === 0) formulaTexto = [linha, coluna]; // o texto vem no registro STRING seguinte
        else if (d[6] === 1) por(linha, coluna, d[8] === 1);
        else if (d[6] === 3) por(linha, coluna, "");
      } else if (tipo === STRING && formulaTexto && d.length >= 3) {
        por(formulaTexto[0], formulaTexto[1], textoDoRegistro(d, 0, false));
        formulaTexto = null;
      } else if (tipo === BOOLERR && d.length >= 8) {
        por(linha, coluna, d[7] === 0 ? d[6] === 1 : null);
      } else if (tipo === MERGEDCELLS && d.length >= 2) {
        const quantas = Math.min(v.getUint16(0, true), Math.floor((d.length - 2) / 8));
        for (let i = 0; i < quantas && mesclas.length < LIMITE_MESCLAS; i++) {
          const p = 2 + i * 8;
          mesclas.push({ linha1: v.getUint16(p, true), linha2: v.getUint16(p + 2, true), coluna1: v.getUint16(p + 4, true), coluna2: v.getUint16(p + 6, true) });
        }
      }
    }
    // Buracos do array viram null, para quem percorre as linhas não tropeçar em undefined.
    const cheias = Array.from({ length: linhas.length }, (_, l) => Array.from({ length: linhas[l]?.length ?? 0 }, (_, c) => linhas[l]?.[c] ?? null));
    return { nome, linhas: cheias, mesclas };
  });
}

/** Nome da coluna no estilo do Excel: 0 → A, 25 → Z, 26 → AA. */
export function nomeColuna(indice: number): string {
  let n = indice + 1;
  let nome = "";
  while (n > 0) {
    const resto = (n - 1) % 26;
    nome = String.fromCharCode(65 + resto) + nome;
    n = Math.floor((n - 1) / 26);
  }
  return nome;
}
