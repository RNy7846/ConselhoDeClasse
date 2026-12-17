import { CheckCircle2, Info, OctagonAlert, Play, ShieldCheck, Square, TriangleAlert } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";

import { ErroApi, mensagemDeErro } from "../api/cliente";
import { sync } from "../api/endpoints";
import { acompanharSync } from "../api/sse";
import type { EventoSync, SyncJob, TipoSync } from "../api/tipos";
import { useAplicacao } from "../app/Contexto";
import { useSessao } from "../auth/Sessao";
import { duracao, inteiro, ROTULO_STATUS_SYNC } from "../lib/formato";
import { Aviso, BarraProgresso, Botao, CaixaErro, Campo, Entrada, Modal, cx } from "./ui";

const LIMITE_LOG = 300;

function Formulario({ aoIniciar }: { aoIniciar: (job: SyncJob) => void }) {
  const { config, turmas, ano, syncStatus } = useAplicacao();
  const [tipo, setTipo] = useState<TipoSync>("completa");
  const [periodos, setPeriodos] = useState<number[]>([]);
  const [codigos, setCodigos] = useState<string[]>([]);
  const [usuarioSige, setUsuarioSige] = useState("");
  const [senhaSige, setSenhaSige] = useState("");
  const [erro, setErro] = useState<unknown>(null);
  const [enviando, setEnviando] = useState(false);
  const totalPeriodos = config?.numero_periodos ?? 4;
  const incrementalInvalida = tipo === "incremental" && !periodos.length && !codigos.length;

  function alternar<T>(lista: T[], valor: T): T[] {
    return lista.includes(valor) ? lista.filter((v) => v !== valor) : [...lista, valor];
  }

  async function enviar(e: FormEvent) {
    e.preventDefault();
    setErro(null);
    setEnviando(true);
    // A senha do SIGE vive só neste estado até o envio; é apagada logo em seguida,
    // tenha o pedido dado certo ou não. Nunca vai para storage, URL ou log.
    const credenciais = { usuario: usuarioSige.trim(), senha: senhaSige };
    setSenhaSige("");
    try {
      const job = await sync.iniciar({
        tipo,
        ano_letivo: ano ?? undefined,
        periodos: tipo === "incremental" && periodos.length ? [...periodos].sort() : undefined,
        turmas: tipo === "incremental" && codigos.length ? codigos : undefined,
        credenciais,
      });
      aoIniciar(job);
    } catch (err) {
      if (err instanceof ErroApi && err.codigo === "sync_em_andamento" && typeof err.extras.job_id === "string") {
        aoIniciar(await sync.obter(err.extras.job_id));
        return;
      }
      setErro(err);
    } finally {
      setEnviando(false);
    }
  }

  return (
    <form id="form-sync" onSubmit={enviar} className="space-y-4" autoComplete="off">
      {syncStatus?.modo_coletor === "mock" ? (
        <Aviso>
          <strong>Coletor simulado ativo.</strong> Use qualquer usuário e senha. Para testar falhas: senha{" "}
          <code>errada</code> simula login inválido; usuário <code>captcha</code> simula CAPTCHA.
        </Aviso>
      ) : (
        <Aviso>Coleta real do portal SIGE ({config?.sige_base_url ?? "URL não configurada"}).</Aviso>
      )}
      {Boolean(erro) && <CaixaErro erro={erro} />}

      <fieldset>
        <legend className="mb-1.5 text-sm font-medium">Tipo de sincronização</legend>
        <div className="grid gap-2 sm:grid-cols-2">
          {(
            [
              ["completa", "Completa", "Todas as turmas e períodos do ano letivo."],
              ["incremental", "Incremental", "Só os períodos ou turmas escolhidos (mais rápida)."],
            ] as const
          ).map(([valor, rotulo, texto]) => (
            <label
              key={valor}
              className={cx(
                "cursor-pointer rounded-lg border p-3 text-sm",
                tipo === valor ? "border-marca-500 bg-marca-50" : "border-borda hover:bg-plano",
              )}
            >
              <input type="radio" name="tipo" value={valor} checked={tipo === valor} onChange={() => setTipo(valor)} className="sr-only" />
              <span className="font-medium">{rotulo}</span>
              <span className="mt-0.5 block text-tinta-2">{texto}</span>
            </label>
          ))}
        </div>
      </fieldset>

      {tipo === "incremental" && (
        <div className="space-y-3 rounded-lg border border-grade p-3">
          <fieldset>
            <legend className="mb-1 text-sm font-medium">Períodos</legend>
            <div className="flex flex-wrap gap-2">
              {Array.from({ length: totalPeriodos }, (_, i) => i + 1).map((p) => (
                <label key={p} className="inline-flex items-center gap-1.5 text-sm">
                  <input type="checkbox" checked={periodos.includes(p)} onChange={() => setPeriodos((l) => alternar(l, p))} />
                  {p}º
                </label>
              ))}
            </div>
          </fieldset>
          {turmas.length > 0 && (
            <fieldset>
              <legend className="mb-1 text-sm font-medium">Turmas (opcional)</legend>
              <div className="relative grid max-h-32 grid-cols-2 gap-1 overflow-y-auto sm:grid-cols-3">
                {turmas.map((t) => (
                  <label key={t.id} className="inline-flex items-center gap-1.5 text-sm">
                    <input type="checkbox" checked={codigos.includes(t.codigo_sige)} onChange={() => setCodigos((l) => alternar(l, t.codigo_sige))} />
                    {t.nome}
                  </label>
                ))}
              </div>
            </fieldset>
          )}
          {incrementalInvalida && <p className="text-xs text-critico-texto">Escolha ao menos um período ou uma turma.</p>}
        </div>
      )}

      <div className="grid gap-3 sm:grid-cols-2">
        <Campo rotulo="Usuário do SIGE">
          {(p) => (
            <Entrada {...p} value={usuarioSige} onChange={(e) => setUsuarioSige(e.target.value)} autoComplete="off" spellCheck={false} />
          )}
        </Campo>
        <Campo rotulo="Senha do SIGE">
          {(p) => (
            <Entrada
              {...p}
              type="password"
              value={senhaSige}
              onChange={(e) => setSenhaSige(e.target.value)}
              autoComplete="new-password"
              data-lpignore="true"
            />
          )}
        </Campo>
      </div>
      <p className="flex items-start gap-2 text-xs text-tinta-2">
        <ShieldCheck className="size-4 shrink-0 text-bom" aria-hidden />
        A senha do SIGE é usada apenas durante o login do coletor e descartada em seguida: não é salva no
        navegador, no banco de dados nem nos logs.
      </p>
      <div className="flex justify-end">
        <Botao
          type="submit"
          variante="primario"
          icone={Play}
          carregando={enviando}
          disabled={!usuarioSige.trim() || !senhaSige || incrementalInvalida}
        >
          Iniciar sincronização
        </Botao>
      </div>
    </form>
  );
}

function Acompanhamento({ jobId, aoNova }: { jobId: string; aoNova: () => void }) {
  const { tem } = useSessao();
  const { atualizarSyncStatus, dadosAtualizados } = useAplicacao();
  const [job, setJob] = useState<SyncJob | null>(null);
  const [eventos, setEventos] = useState<EventoSync[]>([]);
  const [ultimo, setUltimo] = useState<EventoSync | null>(null);
  const [erro, setErro] = useState<unknown>(null);
  const [reconectando, setReconectando] = useState(0);
  const [cancelando, setCancelando] = useState(false);
  const fimLog = useRef<HTMLLIElement>(null);

  useEffect(() => {
    const controle = new AbortController();
    setEventos([]);
    setUltimo(null);
    sync.obter(jobId).then(setJob).catch(setErro);
    acompanharSync(jobId, {
      sinal: controle.signal,
      aoReconectar: setReconectando,
      aoEvento: (ev) => {
        setReconectando(0);
        setUltimo(ev);
        if (ev.tipo !== "progresso") setEventos((l) => [...l.slice(-LIMITE_LOG), ev]);
        if (ev.tipo === "fim") {
          void sync.obter(jobId).then(setJob);
          atualizarSyncStatus();
          if (ev.status === "concluida") dadosAtualizados();
        }
      },
    }).catch((e: unknown) => {
      if (!controle.signal.aborted) setErro(e);
    });
    return () => controle.abort();
  }, [jobId, atualizarSyncStatus, dadosAtualizados]);

  useEffect(() => {
    // Em navegadores recentes scrollIntoView devolve uma Promise: não pode virar o retorno do efeito.
    void fimLog.current?.scrollIntoView({ block: "nearest" });
  }, [eventos.length]);

  const status = ultimo?.status ?? job?.status ?? "na_fila";
  const progresso = ultimo?.progresso ?? job?.progresso ?? 0;
  const finalizado = status === "concluida" || status === "falhou" || status === "cancelada";
  const estat = job?.estatisticas && finalizado ? job.estatisticas : null;

  async function cancelar() {
    setCancelando(true);
    try {
      setJob(await sync.cancelar(jobId));
    } catch (e) {
      setErro(e);
    } finally {
      setCancelando(false);
    }
  }

  const etapa = useMemo(() => {
    if (!ultimo) return "Conectando ao acompanhamento ao vivo…";
    if (ultimo.tipo === "progresso") {
      return [ultimo.turma, ultimo.disciplina].filter(Boolean).join(" · ") || ultimo.mensagem;
    }
    return ultimo.mensagem;
  }, [ultimo]);

  return (
    <div className="space-y-4">
      {Boolean(erro) && <CaixaErro erro={erro} />}
      <div>
        <div className="mb-1.5 flex items-center justify-between text-sm">
          <span className="font-medium">
            {ROTULO_STATUS_SYNC[status]}
            {status === "na_fila" && job?.posicao_fila ? ` (posição ${job.posicao_fila})` : ""}
          </span>
          <span className="tabular text-tinta-2">{Math.round(progresso)}%</span>
        </div>
        <BarraProgresso valor={progresso} rotulo="Progresso da sincronização" />
        <p className="mt-1.5 truncate text-sm text-tinta-2" aria-live="polite">
          {reconectando > 0 ? `Conexão interrompida, reconectando (tentativa ${reconectando})…` : etapa}
        </p>
      </div>

      {status === "concluida" && estat && (
        <div className="flex items-start gap-2 rounded-lg border border-bom/30 bg-bom-fundo p-3 text-sm text-bom-texto">
          <CheckCircle2 className="mt-0.5 size-4 shrink-0" aria-hidden />
          <div>
            <p className="font-medium">Sincronização concluída em {duracao(estat.duracao_s)}.</p>
            <p>
              {inteiro(estat.turmas)} turmas · {inteiro(estat.alunos)} alunos · {inteiro(estat.registros)} registros de notas e faltas
            </p>
          </div>
        </div>
      )}
      {status === "falhou" && (
        <div className="flex items-start gap-2 rounded-lg border border-critico/30 bg-critico-fundo p-3 text-sm text-critico-texto">
          <OctagonAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
          <p>{job?.mensagem_erro ?? ultimo?.mensagem ?? "A sincronização falhou."} Nenhum dado parcial foi gravado.</p>
        </div>
      )}

      <div>
        <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-tinta-2">Registro</p>
        <ol className="relative max-h-56 space-y-1 overflow-y-auto rounded-lg border border-grade bg-plano p-2 font-mono text-xs">
          {eventos.length === 0 && <li className="text-tinta-2">Aguardando eventos…</li>}
          {eventos.map((ev) => (
            <li key={ev.seq} className="flex gap-2">
              <span className="shrink-0 text-tinta-2">{new Date(ev.ts).toLocaleTimeString("pt-BR")}</span>
              {ev.nivel === "aviso" ? (
                <TriangleAlert className="mt-px size-3.5 shrink-0 text-alerta-texto" aria-label="Aviso" />
              ) : ev.nivel === "erro" ? (
                <OctagonAlert className="mt-px size-3.5 shrink-0 text-critico" aria-label="Erro" />
              ) : (
                <Info className="mt-px size-3.5 shrink-0 text-marca-500" aria-hidden />
              )}
              <span className="break-words">{ev.mensagem}</span>
            </li>
          ))}
          <li ref={fimLog} aria-hidden />
        </ol>
        {estat?.total_avisos ? (
          <p className="mt-1 text-xs text-tinta-2">{estat.total_avisos} aviso(s) durante a coleta.</p>
        ) : null}
      </div>

      <div className="flex justify-end gap-2">
        {!finalizado && tem("gestao") && (
          <Botao variante="perigo" icone={Square} carregando={cancelando} onClick={cancelar}>
            Cancelar sincronização
          </Botao>
        )}
        {finalizado && tem("gestao") && <Botao onClick={aoNova}>Nova sincronização</Botao>}
      </div>
    </div>
  );
}

export function SyncModal({ jobInicial, aoFechar }: { jobInicial?: string; aoFechar: () => void }) {
  const { tem } = useSessao();
  const [jobId, setJobId] = useState<string | undefined>(jobInicial);
  const { atualizarSyncStatus } = useAplicacao();

  return (
    <Modal titulo="Sincronizar com o SIGE" aoFechar={aoFechar} largura="max-w-2xl">
      {jobId ? (
        <Acompanhamento jobId={jobId} aoNova={() => setJobId(undefined)} />
      ) : tem("gestao") ? (
        <Formulario
          aoIniciar={(job) => {
            setJobId(job.id);
            atualizarSyncStatus();
          }}
        />
      ) : (
        <p className="text-sm text-tinta-2">{mensagemDeErro(new Error("Apenas a gestão pode iniciar sincronizações."))}</p>
      )}
    </Modal>
  );
}
