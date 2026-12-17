// Estado global da área logada: ano letivo selecionado, configuração institucional, turmas do
// ano, status da sincronização e uma "versão dos dados" que as telas usam para recarregar
// quando uma sincronização termina.

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";

import { catalogo, configuracao, sync } from "../api/endpoints";
import type { Configuracao, SyncStatus, Turma } from "../api/tipos";
import { useSessao } from "../auth/Sessao";

const CHAVE_ANO = "sige-conselho.ano";

interface Aplicacao {
  config: Configuracao | null;
  anos: number[];
  ano: number | null;
  definirAno: (ano: number) => void;
  turmas: Turma[];
  versaoDados: number;
  dadosAtualizados: () => void;
  syncStatus: SyncStatus | null;
  atualizarSyncStatus: () => void;
  syncAberta: { jobId?: string } | null;
  abrirSync: (jobId?: string) => void;
  fecharSync: () => void;
}

const Contexto = createContext<Aplicacao | null>(null);

export function ProvedorAplicacao({ children }: { children: ReactNode }) {
  const { tem } = useSessao();
  const [config, setConfig] = useState<Configuracao | null>(null);
  const [anos, setAnos] = useState<number[]>([]);
  const [ano, setAno] = useState<number | null>(() => {
    const salvo = Number(sessionStorage.getItem(CHAVE_ANO));
    return Number.isInteger(salvo) && salvo > 2000 ? salvo : null;
  });
  const [turmas, setTurmas] = useState<Turma[]>([]);
  const [versaoDados, setVersaoDados] = useState(0);
  const [syncStatus, setSyncStatus] = useState<SyncStatus | null>(null);
  const [syncAberta, setSyncAberta] = useState<{ jobId?: string } | null>(null);
  const [versaoStatus, setVersaoStatus] = useState(0);

  useEffect(() => {
    const controle = new AbortController();
    Promise.all([configuracao.obter({ sinal: controle.signal }), catalogo.anos({ sinal: controle.signal })])
      .then(([cfg, lista]) => {
        setConfig(cfg);
        setAnos(lista);
        setAno((atual) => atual ?? (lista.includes(cfg.ano_letivo_atual) || !lista.length ? cfg.ano_letivo_atual : (lista[0] ?? cfg.ano_letivo_atual)));
      })
      .catch(() => undefined);
    return () => controle.abort();
  }, [versaoDados]);

  useEffect(() => {
    if (ano === null) return;
    const controle = new AbortController();
    catalogo
      .turmas(ano, { sinal: controle.signal })
      .then(setTurmas)
      .catch(() => undefined);
    return () => controle.abort();
  }, [ano, versaoDados]);

  // Status da sincronização: a cada 5 s enquanto há coleta ativa; senão a cada 60 s.
  const ativa = Boolean(syncStatus?.em_execucao || syncStatus?.na_fila.length);
  const ultimaConcluida = useRef<string | null | undefined>(undefined);
  useEffect(() => {
    const controle = new AbortController();
    const carregar = () =>
      sync
        .status({ sinal: controle.signal })
        .then((s) => {
          const id = s.ultima_concluida?.id ?? null;
          // Nova sincronização concluída desde a última leitura: as telas recarregam.
          if (ultimaConcluida.current !== undefined && id !== ultimaConcluida.current) {
            setVersaoDados((v) => v + 1);
          }
          ultimaConcluida.current = id;
          setSyncStatus(s);
        })
        .catch(() => undefined);
    void carregar();
    const intervalo = setInterval(carregar, ativa ? 5000 : 60000);
    return () => {
      controle.abort();
      clearInterval(intervalo);
    };
  }, [ativa, versaoStatus]);

  const definirAno = useCallback((novo: number) => {
    sessionStorage.setItem(CHAVE_ANO, String(novo));
    setAno(novo);
  }, []);
  const dadosAtualizados = useCallback(() => setVersaoDados((v) => v + 1), []);
  const atualizarSyncStatus = useCallback(() => setVersaoStatus((v) => v + 1), []);
  const podeSync = tem("gestao", "coordenacao");
  const abrirSync = useCallback((jobId?: string) => setSyncAberta({ jobId }), []);
  const fecharSync = useCallback(() => setSyncAberta(null), []);

  const valor = useMemo<Aplicacao>(
    () => ({
      config,
      anos: anos.length ? anos : config ? [config.ano_letivo_atual] : [],
      ano,
      definirAno,
      turmas,
      versaoDados,
      dadosAtualizados,
      syncStatus,
      atualizarSyncStatus,
      syncAberta: podeSync ? syncAberta : null,
      abrirSync,
      fecharSync,
    }),
    [config, anos, ano, definirAno, turmas, versaoDados, dadosAtualizados, syncStatus, atualizarSyncStatus, podeSync, syncAberta, abrirSync, fecharSync],
  );
  return <Contexto.Provider value={valor}>{children}</Contexto.Provider>;
}

export function useAplicacao(): Aplicacao {
  const ctx = useContext(Contexto);
  if (!ctx) throw new Error("useAplicacao fora do ProvedorAplicacao");
  return ctx;
}
