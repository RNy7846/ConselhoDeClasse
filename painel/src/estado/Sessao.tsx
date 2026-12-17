// Estado do painel: SOMENTE em memória (nada em localStorage, sessionStorage, cookies ou
// IndexedDB). Recarregar a página, fechar a aba ou "Sair" apaga tudo, inclusive a sessão do SIGE.

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { flushSync } from "react-dom";

import { criarParametros, type Parametros } from "../analise/motor";
import { analisarTurma, type AnaliseTurma } from "../analise/turma";
import { gerarExemplo } from "../dados/exemplo";
import type { DadosSige } from "../dados/modelo";
import type { ClienteSige, PaginaSige } from "../sige/cliente";
import type { Rede } from "../sige/login";

/** Sem uso por este tempo, o painel sai sozinho (computadores compartilhados na escola). */
export const INATIVIDADE_MS = 30 * 60 * 1000;

export interface ConexaoSige {
  cliente: ClienteSige;
  usuario: string;
  rede: Rede;
  conectadoEm: Date;
  paginas: PaginaSige[]; // páginas abertas pelo mapa (a primeira é a de após o login)
}

interface ValorSessao {
  dados: DadosSige | null;
  analises: AnaliseTurma[];
  criterios: Parametros;
  sige: ConexaoSige | null;
  avisoSaida: string | null;
  abrirExemplo: () => void;
  abrirDados: (dados: DadosSige) => void;
  conectar: (conexao: ConexaoSige) => void;
  abrirPaginaSige: (pagina: PaginaSige) => void;
  voltarPaginaSige: (indice: number) => void;
  definirCriterios: (parcial: Partial<Parametros>) => void;
  sair: (aviso?: string) => void;
  limparAviso: () => void;
}

const Contexto = createContext<ValorSessao | null>(null);

export function ProvedorSessao({ children }: { children: ReactNode }) {
  const [dados, setDados] = useState<DadosSige | null>(null);
  const [sige, setSige] = useState<ConexaoSige | null>(null);
  const [criterios, setCriterios] = useState<Parametros>(() => criarParametros());
  const [avisoSaida, setAvisoSaida] = useState<string | null>(null);
  const sigeRef = useRef<ConexaoSige | null>(null);
  sigeRef.current = sige;

  const sair = useCallback((aviso?: string) => {
    sigeRef.current?.cliente.encerrar();
    setSige(null);
    setDados(null);
    setCriterios(criarParametros());
    setAvisoSaida(aviso ?? null);
  }, []);

  const abrirExemplo = useCallback(() => setDados(gerarExemplo().dados), []);
  const abrirDados = useCallback((d: DadosSige) => setDados(d), []);
  const conectar = useCallback((c: ConexaoSige) => {
    setAvisoSaida(null);
    setSige(c);
  }, []);
  const abrirPaginaSige = useCallback((p: PaginaSige) => setSige((s) => (s ? { ...s, paginas: [...s.paginas, p] } : s)), []);
  const voltarPaginaSige = useCallback(
    (indice: number) => setSige((s) => (s ? { ...s, paginas: s.paginas.slice(0, Math.max(1, indice + 1)) } : s)),
    [],
  );
  const definirCriterios = useCallback((parcial: Partial<Parametros>) => setCriterios((c) => criarParametros({ ...c, ...parcial })), []);
  const limparAviso = useCallback(() => setAvisoSaida(null), []);

  // Com sessão do SIGE ou dados reais na tela:
  // - saída automática após 30 min sem uso, medida pelo relógio (o navegador pausa temporizadores
  //   de abas em segundo plano; ao voltar à aba, o tempo vencido é conferido na hora);
  // - sair da página (outro site, fechar a aba) apaga tudo antes: o botão Voltar não traz os
  //   dados de volta da memória do navegador.
  const sensivel = sige !== null || dados?.origem === "sige";
  useEffect(() => {
    if (!sensivel) return;
    let ultimoUso = Date.now();
    const venceu = () => Date.now() - ultimoUso >= INATIVIDADE_MS;
    const expirar = () => sair("Por segurança, o painel saiu sozinho depois de 30 minutos sem uso. Os dados foram apagados desta aba.");
    const conferir = () => {
      if (venceu()) expirar();
    };
    const usar = () => {
      if (venceu()) expirar(); // o primeiro clique depois do prazo não renova a sessão
      else ultimoUso = Date.now();
    };
    const aoVoltar = () => {
      if (document.visibilityState === "visible") conferir();
    };
    const aoSairDaPagina = () => flushSync(() => sair());
    const intervalo = window.setInterval(conferir, 15_000);
    const eventos = ["pointerdown", "keydown", "wheel", "touchstart"] as const;
    for (const e of eventos) window.addEventListener(e, usar, { passive: true, capture: true });
    document.addEventListener("visibilitychange", aoVoltar);
    window.addEventListener("focus", conferir);
    window.addEventListener("pageshow", conferir);
    window.addEventListener("pagehide", aoSairDaPagina);
    return () => {
      window.clearInterval(intervalo);
      for (const e of eventos) window.removeEventListener(e, usar, { capture: true });
      document.removeEventListener("visibilitychange", aoVoltar);
      window.removeEventListener("focus", conferir);
      window.removeEventListener("pageshow", conferir);
      window.removeEventListener("pagehide", aoSairDaPagina);
    };
  }, [sensivel, sair]);

  // Dados reais na tela: avisa antes de recarregar/fechar (eles não ficam guardados).
  useEffect(() => {
    if (dados?.origem !== "sige") return;
    const avisar = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", avisar);
    return () => window.removeEventListener("beforeunload", avisar);
  }, [dados]);

  const analises = useMemo(
    () => (dados ? dados.turmas.map((t) => analisarTurma(t, dados.periodos, criterios)) : []),
    [dados, criterios],
  );

  const valor = useMemo<ValorSessao>(
    () => ({
      dados,
      analises,
      criterios,
      sige,
      avisoSaida,
      abrirExemplo,
      abrirDados,
      conectar,
      abrirPaginaSige,
      voltarPaginaSige,
      definirCriterios,
      sair,
      limparAviso,
    }),
    [dados, analises, criterios, sige, avisoSaida, abrirExemplo, abrirDados, conectar, abrirPaginaSige, voltarPaginaSige, definirCriterios, sair, limparAviso],
  );
  return <Contexto.Provider value={valor}>{children}</Contexto.Provider>;
}

export function useSessao(): ValorSessao {
  const v = useContext(Contexto);
  if (!v) throw new Error("useSessao fora do ProvedorSessao");
  return v;
}
