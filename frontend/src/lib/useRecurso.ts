import { useCallback, useEffect, useRef, useState } from "react";

import { ErroApi } from "../api/cliente";

export interface Recurso<T> {
  dados: T | undefined;
  erro: ErroApi | Error | null;
  carregando: boolean;
  recarregar: () => void;
  definir: (atualizar: (atual: T | undefined) => T | undefined) => void;
}

/**
 * Carrega um recurso assíncrono, cancelando a requisição anterior quando as dependências
 * mudam (evita respostas fora de ordem) ou quando o componente desmonta.
 */
export function useRecurso<T>(
  buscar: (sinal: AbortSignal) => Promise<T>,
  deps: readonly unknown[],
  ativo = true,
): Recurso<T> {
  const [dados, setDados] = useState<T | undefined>(undefined);
  const [erro, setErro] = useState<ErroApi | Error | null>(null);
  const [carregando, setCarregando] = useState(ativo);
  const [versao, setVersao] = useState(0);
  const buscarRef = useRef(buscar);
  buscarRef.current = buscar;

  useEffect(() => {
    if (!ativo) {
      setCarregando(false);
      return;
    }
    const controle = new AbortController();
    setCarregando(true);
    setErro(null);
    buscarRef
      .current(controle.signal)
      .then((resultado) => {
        if (!controle.signal.aborted) setDados(resultado);
      })
      .catch((e: unknown) => {
        if (controle.signal.aborted || (e instanceof DOMException && e.name === "AbortError")) return;
        setErro(e instanceof Error ? e : new Error(String(e)));
      })
      .finally(() => {
        if (!controle.signal.aborted) setCarregando(false);
      });
    return () => controle.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, versao, ativo]);

  const recarregar = useCallback(() => setVersao((v) => v + 1), []);
  const definir = useCallback((f: (atual: T | undefined) => T | undefined) => setDados(f), []);
  return { dados, erro, carregando, recarregar, definir };
}
