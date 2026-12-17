/**
 * Montagem de planilhas .xls (OLE2 + BIFF8) byte a byte, só para os testes: permite cobrir
 * casos difíceis (textos divididos entre registros, mini fluxo, arquivos corrompidos) sem
 * guardar no repositório arquivos binários gerados por outros programas.
 */

export const u16 = (n: number) => [n & 0xff, (n >> 8) & 0xff];
export const u32 = (n: number) => [n & 0xff, (n >> 8) & 0xff, (n >> 16) & 0xff, (n >>> 24) & 0xff];
export const f64 = (n: number) => {
  const d = new DataView(new ArrayBuffer(8));
  d.setFloat64(0, n, true);
  return Array.from(new Uint8Array(d.buffer));
};
export const latin1 = (t: string) => Array.from(t, (c) => c.charCodeAt(0));
export const utf16 = (t: string) => Array.from(t).flatMap((c) => u16(c.charCodeAt(0)));
export const registro = (tipo: number, dados: number[]) => [...u16(tipo), ...u16(dados.length), ...dados];
export const bof = (tipo: number) => registro(0x0809, [...u16(0x0600), ...u16(tipo), ...new Array<number>(12).fill(0)]);
export const eof = () => registro(0x000a, []);
export const celula = (linha: number, coluna: number) => [...u16(linha), ...u16(coluna), ...u16(15)];

/** Fluxo Workbook (BIFF8) com as abas e uma tabela de textos já dividida em SST + CONTINUE. */
export function livro(abas: { nome: string; registros: number[] }[], sst: number[][] = [], antesDasAbas: number[] = []): Uint8Array {
  const tamanhoFolha = (nome: string) => 4 + 8 + nome.length;
  const sstBytes = sst.flatMap((dados, i) => registro(i === 0 ? 0x00fc : 0x003c, dados));
  const tamanhoGlobais = bof(5).length + antesDasAbas.length + abas.reduce((t, a) => t + tamanhoFolha(a.nome), 0) + sstBytes.length + eof().length;
  let posicao = tamanhoGlobais;
  const folhas = abas.flatMap((a) => {
    const r = registro(0x0085, [...u32(posicao), 0, 0, a.nome.length, 0, ...latin1(a.nome)]);
    posicao += bof(0x10).length + a.registros.length + eof().length;
    return r;
  });
  return new Uint8Array([
    ...bof(5),
    ...antesDasAbas,
    ...folhas,
    ...sstBytes,
    ...eof(),
    ...abas.flatMap((a) => [...bof(0x10), ...a.registros, ...eof()]),
  ]);
}

/** Contêiner OLE2 com setores de 512 bytes; fluxos abaixo de 4096 bytes vão para o mini fluxo. */
export function ole(fluxos: [string, Uint8Array][]): Uint8Array {
  const FIM = 0xfffffffe;
  const pequenos = fluxos.filter(([, d]) => d.length < 4096);
  const grandes = fluxos.filter(([, d]) => d.length >= 4096);
  const blocosMini = pequenos.map(([, d]) => Math.ceil(d.length / 64));
  const totalMini = blocosMini.reduce((a, b) => a + b, 0);
  const setoresMiniFluxo = Math.ceil((totalMini * 64) / 512);
  const setoresMiniFat = totalMini ? Math.ceil((totalMini * 4) / 512) : 0;
  const setoresGrandes = grandes.map(([, d]) => Math.ceil(d.length / 512));
  const setoresDiretorio = Math.ceil((fluxos.length + 1) / 4);
  const resto = setoresDiretorio + setoresMiniFat + setoresMiniFluxo + setoresGrandes.reduce((a, b) => a + b, 0);
  let setoresFat = 1;
  while (setoresFat * 128 < setoresFat + resto) setoresFat++;

  const fat: number[] = new Array<number>(setoresFat * 128).fill(0xffffffff);
  let proximo = 0;
  const reservar = (quantos: number) => {
    const inicio = proximo;
    for (let i = 0; i < quantos; i++) fat[inicio + i] = i === quantos - 1 ? FIM : inicio + i + 1;
    proximo += quantos;
    return quantos ? inicio : FIM;
  };
  for (let i = 0; i < setoresFat; i++) fat[proximo++] = 0xfffffffd;
  const inicioDiretorio = reservar(setoresDiretorio);
  const inicioMiniFat = reservar(setoresMiniFat);
  const inicioMiniFluxo = reservar(setoresMiniFluxo);
  const iniciosGrandes = setoresGrandes.map((n) => reservar(n));

  const arquivo = new Uint8Array(512 * (1 + proximo));
  const v = new DataView(arquivo.buffer);
  arquivo.set([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);
  v.setUint16(24, 0x3e, true);
  v.setUint16(26, 3, true);
  v.setUint16(28, 0xfffe, true);
  v.setUint16(30, 9, true);
  v.setUint16(32, 6, true);
  v.setUint32(44, setoresFat, true);
  v.setUint32(48, inicioDiretorio, true);
  v.setUint32(56, 4096, true);
  v.setUint32(60, inicioMiniFat, true);
  v.setUint32(64, setoresMiniFat, true);
  v.setUint32(68, FIM, true);
  for (let i = 0; i < 109; i++) v.setUint32(76 + i * 4, i < setoresFat ? i : 0xffffffff, true);
  const deSetor = (s: number) => 512 * (s + 1);
  fat.forEach((f, i) => v.setUint32(deSetor(0) + i * 4, f, true));

  // Mini FAT e mini fluxo.
  let bloco = 0;
  const iniciosMini = pequenos.map(([, d], k) => {
    const n = blocosMini[k] ?? 0;
    const inicio = bloco;
    for (let i = 0; i < n; i++) v.setUint32(deSetor(inicioMiniFat) + (bloco + i) * 4, i === n - 1 ? FIM : bloco + i + 1, true);
    arquivo.set(d, deSetor(inicioMiniFluxo) + bloco * 64); // setores do mini fluxo são consecutivos aqui
    bloco += n;
    return inicio;
  });
  grandes.forEach(([, d], k) => arquivo.set(d, deSetor(iniciosGrandes[k] ?? 0)));

  // Diretório: raiz + fluxos (a árvore não importa para o leitor).
  const entrada = (i: number, nome: string, tipo: number, inicio: number, tamanho: number) => {
    const p = deSetor(inicioDiretorio) + i * 128;
    Array.from(nome).forEach((c, k) => v.setUint16(p + k * 2, c.charCodeAt(0), true));
    v.setUint16(p + 64, (nome.length + 1) * 2, true);
    arquivo[p + 66] = tipo;
    v.setUint32(p + 68, 0xffffffff, true);
    v.setUint32(p + 72, i < fluxos.length ? i + 1 : 0xffffffff, true);
    v.setUint32(p + 76, i === 0 && fluxos.length ? 1 : 0xffffffff, true);
    v.setUint32(p + 116, inicio, true);
    v.setUint32(p + 120, tamanho, true);
  };
  entrada(0, "Root Entry", 5, totalMini ? inicioMiniFluxo : FIM, totalMini * 64);
  fluxos.forEach(([nome, d], i) => {
    const k = pequenos.findIndex(([n]) => n === nome);
    const g = grandes.findIndex(([n]) => n === nome);
    entrada(i + 1, nome, 2, k >= 0 ? (iniciosMini[k] ?? 0) : (iniciosGrandes[g] ?? 0), d.length);
  });
  return arquivo;
}
