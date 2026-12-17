// Login no módulo Acadêmico do SIGE Escola, reproduzindo o caminho do navegador:
//   1. GET  /main.html                      (página inicial, cookies do firewall)
//   2. POST /login.asp  nrAcesso=1           (o clique em "Acadêmico" abre a tela de login)
//   3. POST /login.asp  usuário, senha, rede (o formulário frmLogin)
// A senha só existe dentro desta função e é apagada do objeto de credenciais ao terminar,
// com sucesso ou erro. Ela nunca é gravada nem registrada.

import { ErroSige, type ClienteSige, type PaginaSige } from "./cliente";
import { ehTelaLogin, lerFormularioLogin, mensagemAlerta, verificarPagina } from "./paginas";

export type Rede = "estado" | "municipio";
export const CODIGO_REDE: Record<Rede, string> = { estado: "1", municipio: "33" };
export const ROTULO_REDE: Record<Rede, string> = { estado: "Estado", municipio: "Município" };

/** Usuário do SIGE para exibir na tela (muitas vezes é o CPF): só os 3 últimos caracteres. */
export function usuarioMascarado(usuario: string): string {
  const u = usuario.trim();
  if (u.length <= 4) return u;
  return "•".repeat(u.length - 3) + u.slice(-3);
}

export interface Credenciais {
  usuario: string;
  senha: string;
  rede: Rede;
}

export type EtapaLogin = "abrindo" | "tela_login" | "entrando";
export const ROTULO_ETAPA: Record<EtapaLogin, string> = {
  abrindo: "Abrindo o SIGE…",
  tela_login: "Abrindo a tela de login do módulo Acadêmico…",
  entrando: "Conferindo usuário e senha…",
};

/** A partir de quantas senhas erradas seguidas o painel pede uma pausa. */
export const FALHAS_ANTES_DA_PAUSA = 3;

/**
 * Espera (ms) antes de permitir outra tentativa depois de `falhas` senhas erradas seguidas:
 * nenhuma até a 2ª; depois 1, 2, 4, 8 minutos… (no máximo 15). Evita bloquear a conta no SIGE e
 * atrapalha quem tenta adivinhar senhas pelo painel.
 */
export function esperaAposFalhas(falhas: number): number {
  if (falhas < FALHAS_ANTES_DA_PAUSA) return 0;
  return Math.min(15 * 60_000, 60_000 * 2 ** (falhas - FALHAS_ANTES_DA_PAUSA));
}

export async function entrarNoSige(
  cliente: ClienteSige,
  credenciais: Credenciais,
  aoProgredir: (etapa: EtapaLogin) => void = () => {},
  sortear: () => number = Math.random,
): Promise<PaginaSige> {
  try {
    const usuario = credenciais.usuario.trim();
    if (!usuario || !credenciais.senha) throw new ErroSige("credenciais", "Informe o usuário e a senha do SIGE.");

    aoProgredir("abrindo");
    const inicial = await cliente.pedir({ metodo: "GET", caminho: "/main.html" });
    verificarPagina(inicial);

    aoProgredir("tela_login");
    const tela = await cliente.pedir({
      metodo: "POST",
      caminho: "/login.asp",
      referencia: "/main.html",
      campos: [
        ["nrAcesso", "1"],
        ["professor", "N"],
      ],
      repetir: true, // só abre a tela; não envia credenciais
    });
    verificarPagina(tela);
    const formulario = lerFormularioLogin(tela);
    if (!formulario) {
      throw new ErroSige("pagina_inesperada", "A tela de login do SIGE mudou e o painel não a reconheceu. Avise o desenvolvedor.");
    }
    if (usuario.length > formulario.maxUsuario) throw new ErroSige("credenciais", `O usuário do SIGE tem no máximo ${formulario.maxUsuario} caracteres.`);
    if (credenciais.senha.length > formulario.maxSenha) throw new ErroSige("credenciais", `A senha do SIGE tem no máximo ${formulario.maxSenha} caracteres.`);

    // Campos na ordem em que o navegador os enviaria; o botão é uma imagem (envia x e y do clique).
    const campos: [string, string][] = formulario.campos.flatMap((c): [string, string][] => {
      if (Array.isArray(c)) return [c];
      switch (c.papel) {
        case "usuario":
          return [[c.nome, usuario]];
        case "senha":
          return [[c.nome, credenciais.senha]];
        case "rede":
          return [[c.nome, CODIGO_REDE[credenciais.rede]]];
        case "clique": {
          const prefixo = c.nome ? `${c.nome}.` : "";
          return [
            [`${prefixo}x`, String(5 + Math.floor(sortear() * 40))],
            [`${prefixo}y`, String(3 + Math.floor(sortear() * 12))],
          ];
        }
      }
    });

    aoProgredir("entrando");
    const resposta = await cliente.pedir({ metodo: "POST", caminho: formulario.acao, referencia: tela.url, campos, repetir: false });
    verificarPagina(resposta);
    if (ehTelaLogin(resposta.html)) {
      const alerta = mensagemAlerta(resposta.html);
      throw new ErroSige(
        "credenciais",
        alerta ? `O SIGE respondeu: “${alerta}”` : "O SIGE não aceitou o usuário e a senha (voltou para a tela de login). Confira também Estado/Município.",
      );
    }
    return resposta;
  } catch (e) {
    cliente.encerrar();
    throw e;
  } finally {
    credenciais.senha = "";
  }
}
