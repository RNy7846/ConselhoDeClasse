import type { DadosSige } from "../dados/modelo";
import { TAMANHO_MAXIMO_ARQUIVO, ErroDados, lerDados } from "../dados/validar";

/** Nome do arquivo baixado. Dados reais começam com "sige-dados" (o repositório recusa esses nomes). */
export function nomeArquivo(dados: DadosSige, agora = new Date()): string {
  const dia = agora.toLocaleDateString("sv-SE"); // AAAA-MM-DD no fuso local
  return dados.origem === "exemplo" ? `painel-exemplo-ficticio-${dia}.json` : `sige-dados-${dia}.json`;
}

export function baixarJson(dados: DadosSige): void {
  const blob = new Blob([JSON.stringify(dados, null, 1)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = nomeArquivo(dados);
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function lerArquivo(arquivo: File): Promise<DadosSige> {
  if (arquivo.size > TAMANHO_MAXIMO_ARQUIVO) throw new ErroDados("Arquivo grande demais (máximo de 50 MB).");
  if (!/\.json$/i.test(arquivo.name) && arquivo.type !== "application/json") throw new ErroDados("Escolha um arquivo .json baixado pelo painel.");
  return lerDados(await arquivo.text());
}
