import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";

import { aoExpirarSessao, definirToken, obterToken } from "../api/cliente";
import { auth } from "../api/endpoints";
import type { Perfil, Usuario } from "../api/tipos";

interface Sessao {
  usuario: Usuario | null;
  iniciando: boolean;
  aviso: string | null;
  entrar: (email: string, senha: string) => Promise<Usuario>;
  sair: (aviso?: string) => void;
  trocarSenha: (atual: string, nova: string) => Promise<void>;
  tem: (...perfis: Perfil[]) => boolean;
}

const Contexto = createContext<Sessao | null>(null);

export function ProvedorSessao({ children }: { children: ReactNode }) {
  const [usuario, setUsuario] = useState<Usuario | null>(null);
  const [iniciando, setIniciando] = useState(() => obterToken() !== null);
  const [aviso, setAviso] = useState<string | null>(null);

  const sair = useCallback((msg?: string) => {
    definirToken(null);
    setUsuario(null);
    setAviso(msg ?? null);
  }, []);

  useEffect(() => {
    aoExpirarSessao((msg) => {
      setUsuario(null);
      setAviso(msg);
    });
    return () => aoExpirarSessao(null);
  }, []);

  useEffect(() => {
    if (!obterToken()) return;
    const controle = new AbortController();
    auth
      .eu({ sinal: controle.signal })
      .then(setUsuario)
      .catch(() => {
        if (!controle.signal.aborted) definirToken(null);
      })
      .finally(() => {
        if (!controle.signal.aborted) setIniciando(false);
      });
    return () => controle.abort();
  }, []);

  const entrar = useCallback(async (email: string, senha: string) => {
    const resposta = await auth.login(email, senha);
    definirToken(resposta.access_token);
    setAviso(null);
    setUsuario(resposta.usuario);
    return resposta.usuario;
  }, []);

  const trocarSenha = useCallback(async (atual: string, nova: string) => {
    const resposta = await auth.trocarSenha(atual, nova);
    definirToken(resposta.access_token);
    setUsuario(resposta.usuario);
  }, []);

  const valor = useMemo<Sessao>(
    () => ({
      usuario,
      iniciando,
      aviso,
      entrar,
      sair,
      trocarSenha,
      tem: (...perfis) => usuario !== null && perfis.includes(usuario.perfil),
    }),
    [usuario, iniciando, aviso, entrar, sair, trocarSenha],
  );
  return <Contexto.Provider value={valor}>{children}</Contexto.Provider>;
}

export function useSessao(): Sessao {
  const ctx = useContext(Contexto);
  if (!ctx) throw new Error("useSessao fora do ProvedorSessao");
  return ctx;
}

/** Usuário logado (para componentes dentro das rotas protegidas). */
export function useUsuario(): Usuario {
  const { usuario } = useSessao();
  if (!usuario) throw new Error("Rota protegida sem usuário");
  return usuario;
}
