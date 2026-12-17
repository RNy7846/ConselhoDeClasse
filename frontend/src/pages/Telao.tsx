// Modo Telão / Conselho de Classe: alto contraste para projeção, navegação por ←/→,
// painel "Ata Viva" (encaminhamentos com responsável/prazo/status) e "Memória do Conselho
// Anterior" (o que foi combinado e o antes/agora de cada aluno).

import {
  ArrowLeft,
  ArrowRight,
  CheckCheck,
  FileDown,
  History,
  LogOut,
  Maximize,
  Minimize,
  NotebookPen,
  Play,
  Plus,
  Save,
  Trash2,
  TrendingDown,
  Undo2,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
import { Link, useParams, useSearchParams } from "react-router";

import { mensagemDeErro } from "../api/cliente";
import { conselhos, encaminhamentos, exportacoes } from "../api/endpoints";
import type {
  Encaminhamento,
  EncaminhamentoPatch,
  ItemPauta,
  OrdemPauta,
  Pauta,
  Semaforo,
  StatusConselho,
  TipoEncaminhamento,
} from "../api/tipos";
import { useSessao } from "../auth/Sessao";
import { useExportar } from "../components/Exportar";
import { useNotificacoes } from "../components/Notificacoes";
import { IconeSemaforo, Modal, Botao, cx } from "../components/ui";
import { STATUS } from "../lib/cores";
import {
  data,
  hojeIso,
  nota,
  opcoes,
  pct,
  ROTULO_EFICACIA,
  ROTULO_QUADRANTE,
  ROTULO_SEMAFORO,
  ROTULO_STATUS_CONSELHO,
  ROTULO_STATUS_ENC,
  ROTULO_TIPO_ENC,
  variacao,
} from "../lib/formato";
import { useRecurso } from "../lib/useRecurso";

const CAMPO_ESCURO =
  "rounded-lg border border-telao-borda bg-telao-3 px-3 text-sm text-telao-tinta placeholder:text-telao-tinta-2/70 focus:border-marca-500 focus:outline-none disabled:opacity-50";
const CAMPO_BLOCO = `${CAMPO_ESCURO} w-full py-2`;

function BotaoEscuro({
  children,
  onClick,
  icone: Icone,
  destaque = false,
  disabled,
  ocupado = false,
  type = "button",
  titulo,
}: {
  children?: ReactNode;
  onClick?: () => void;
  icone?: typeof Play;
  destaque?: boolean;
  disabled?: boolean;
  /** Trabalho em andamento: ignora cliques sem tirar o foco do botão (ao contrário de disabled). */
  ocupado?: boolean;
  type?: "button" | "submit";
  titulo?: string;
}) {
  return (
    <button
      type={type}
      onClick={ocupado ? undefined : onClick}
      disabled={disabled}
      aria-disabled={ocupado || undefined}
      aria-busy={ocupado || undefined}
      title={titulo}
      aria-label={children ? undefined : titulo}
      className={cx(
        "inline-flex h-9 items-center gap-1.5 rounded-lg px-3 text-sm font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-40 aria-busy:cursor-progress aria-busy:opacity-60",
        destaque ? "bg-marca-500 text-white hover:bg-marca-600" : "border border-telao-borda text-telao-tinta hover:bg-telao-3",
      )}
    >
      {Icone && <Icone className="size-4" aria-hidden />}
      {children}
    </button>
  );
}

function SeloSemaforo({ semaforo, grande = false }: { semaforo: Semaforo; grande?: boolean }) {
  return (
    <span
      className={cx(
        "inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border-2 font-semibold",
        grande ? "px-4 py-1.5 text-lg" : "px-2 py-0.5 text-xs",
      )}
      style={{ borderColor: STATUS[semaforo].cor, color: "#f4f4f4" }}
    >
      <IconeSemaforo semaforo={semaforo} className={grande ? "size-5" : "size-3.5"} />
      {ROTULO_SEMAFORO[semaforo]}
    </span>
  );
}

// ------------------------------------------------------------------ aluno em destaque
function CartaoAluno({ item, pauta }: { item: ItemPauta; pauta: Pauta }) {
  const r = item.resumo;
  const p = pauta.parametros;
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="text-lg text-telao-tinta-2">
            {item.numero_chamada !== null ? `Nº ${item.numero_chamada} · ` : ""}Matrícula {item.matricula_sige}
          </p>
          <h2 className="text-4xl font-bold leading-tight tracking-tight xl:text-5xl">{item.nome}</h2>
          {r.quadrante && <p className="mt-1 text-lg text-telao-tinta-2">{ROTULO_QUADRANTE[r.quadrante]}</p>}
        </div>
        <SeloSemaforo semaforo={r.semaforo} grande />
      </div>

      <dl className="grid grid-cols-2 gap-4 md:grid-cols-4">
        {[
          ["Média geral", nota(r.media_geral), `mínima ${nota(p.media_minima)}`],
          ["Frequência", pct(r.frequencia_geral), `mínima ${pct(p.frequencia_minima, 0)}`],
          ["Disciplinas em risco", String(r.disciplinas_vermelho), `${r.disciplinas_amarelo} em atenção`],
          ["Risco por faltas", String(r.disciplinas_risco_falta), "disciplina(s)"],
        ].map(([rotulo, valor, detalhe]) => (
          <div key={rotulo} className="rounded-xl bg-telao-2 px-4 py-3">
            <dt className="text-sm text-telao-tinta-2">{rotulo}</dt>
            <dd className="text-4xl font-bold tabular">{valor}</dd>
            <dd className="text-sm text-telao-tinta-2">{detalhe}</dd>
          </div>
        ))}
      </dl>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 2xl:grid-cols-4">
        {item.disciplinas.map((d) => (
          <div key={d.disciplina_id} className="rounded-xl border-l-4 bg-telao-2 px-4 py-3" style={{ borderLeftColor: STATUS[d.semaforo].cor }}>
            <div className="flex items-start justify-between gap-2">
              <p className="font-semibold">{d.nome}</p>
              <IconeSemaforo semaforo={d.semaforo} className="size-5 shrink-0" />
            </div>
            <p className="mt-1 text-3xl font-bold tabular">{nota(d.media)}</p>
            <p className="text-sm text-telao-tinta-2">
              Freq. {pct(d.frequencia)}
              {d.faltas_restantes !== null && (
                <span className={cx(d.faltas_restantes < 0 && "font-semibold text-[#ff8d8d]")}>
                  {" "}
                  · {d.faltas_restantes < 0 ? `${-d.faltas_restantes} falta(s) além do limite` : `${d.faltas_restantes} falta(s) restante(s)`}
                </span>
              )}
            </p>
            <span className="sr-only">{ROTULO_SEMAFORO[d.semaforo]}</span>
          </div>
        ))}
      </div>

      {(item.quedas.length > 0 || r.motivos.length > 0) && (
        <ul className="grid gap-x-8 gap-y-1.5 text-base xl:grid-cols-2">
          {item.quedas.map((q, i) => (
            <li key={`q${i}`} className="flex items-start gap-2">
              <TrendingDown className="mt-0.5 size-5 shrink-0" style={{ color: STATUS.vermelho.cor }} aria-hidden />
              <span>
                <strong>Queda em {q.disciplina_nome}:</strong> {q.descricao}
              </span>
            </li>
          ))}
          {r.motivos.map((m) => (
            <li key={m} className="flex items-start gap-2">
              <IconeSemaforo
                semaforo={m.includes("reprovação") || m.includes("abaixo da mínima") ? "vermelho" : "amarelo"}
                className="mt-0.5 size-5 shrink-0"
              />
              {m}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

// ------------------------------------------------------------------ Ata Viva
function ItemEncaminhamento({
  e,
  podeEditar,
  podeExcluir,
  aoAtualizar,
  aoExcluir,
  mostrarEficacia = false,
}: {
  e: Encaminhamento;
  podeEditar: boolean;
  podeExcluir: boolean;
  aoAtualizar: (id: number, dados: EncaminhamentoPatch) => void;
  aoExcluir?: (id: number) => void;
  mostrarEficacia?: boolean;
}) {
  const vencido = e.prazo !== null && e.prazo < hojeIso() && (e.status === "pendente" || e.status === "em_andamento");
  return (
    <li className="rounded-lg border border-telao-borda bg-telao-2 p-3 text-sm">
      <div className="flex items-start justify-between gap-2">
        <p className="font-semibold">{ROTULO_TIPO_ENC[e.tipo]}</p>
        {podeExcluir && aoExcluir && (
          <button type="button" onClick={() => aoExcluir(e.id)} className="rounded p-1 text-telao-tinta-2 hover:bg-telao-3 hover:text-telao-tinta" aria-label="Excluir encaminhamento">
            <Trash2 className="size-4" aria-hidden />
          </button>
        )}
      </div>
      <p className="mt-0.5 whitespace-pre-line text-telao-tinta">{e.descricao}</p>
      <p className="mt-1 text-xs text-telao-tinta-2">
        {e.responsavel_nome ? `Responsável: ${e.responsavel_nome}` : "Sem responsável definido"}
        {e.prazo && (
          <span className={cx(vencido && "font-semibold text-[#ffcf5c]")}>
            {" "}
            · Prazo {data(e.prazo)}
            {vencido && " (vencido)"}
          </span>
        )}
      </p>
      <div className="mt-2 flex flex-wrap gap-2">
        <select
          aria-label="Status do encaminhamento"
          className={cx(CAMPO_ESCURO, "h-8")}
          value={e.status}
          disabled={!podeEditar}
          onChange={(ev) => aoAtualizar(e.id, { status: ev.target.value as Encaminhamento["status"] })}
        >
          {opcoes(ROTULO_STATUS_ENC).map((o) => (
            <option key={o.valor} value={o.valor}>
              {o.rotulo}
            </option>
          ))}
        </select>
        {mostrarEficacia && (
          <select
            aria-label="Eficácia do encaminhamento"
            className={cx(CAMPO_ESCURO, "h-8")}
            value={e.eficacia}
            disabled={!podeEditar}
            onChange={(ev) => aoAtualizar(e.id, { eficacia: ev.target.value as Encaminhamento["eficacia"] })}
          >
            {opcoes(ROTULO_EFICACIA).map((o) => (
              <option key={o.valor} value={o.valor}>
                {o.rotulo}
              </option>
            ))}
          </select>
        )}
      </div>
    </li>
  );
}

function NovoEncaminhamento({ aoCriar }: { aoCriar: (dados: { tipo: TipoEncaminhamento; descricao: string; responsavel_nome: string; prazo: string }) => Promise<boolean> }) {
  const [tipo, setTipo] = useState<TipoEncaminhamento>("convocar_responsaveis");
  const [descricao, setDescricao] = useState("");
  const [responsavel, setResponsavel] = useState("");
  const [prazo, setPrazo] = useState("");
  const [enviando, setEnviando] = useState(false);

  async function enviar(e: FormEvent) {
    e.preventDefault();
    setEnviando(true);
    const ok = await aoCriar({ tipo, descricao: descricao.trim(), responsavel_nome: responsavel.trim(), prazo });
    setEnviando(false);
    if (ok) {
      setDescricao("");
      setPrazo("");
    }
  }

  return (
    <form onSubmit={enviar} className="space-y-2 rounded-lg border border-dashed border-telao-borda p-3">
      <p className="text-sm font-semibold">Novo encaminhamento</p>
      <select aria-label="Tipo" className={CAMPO_BLOCO} value={tipo} onChange={(e) => setTipo(e.target.value as TipoEncaminhamento)}>
        {opcoes(ROTULO_TIPO_ENC).map((o) => (
          <option key={o.valor} value={o.valor}>
            {o.rotulo}
          </option>
        ))}
      </select>
      <textarea
        aria-label="Descrição"
        placeholder="O que foi decidido para este aluno?"
        className={cx(CAMPO_BLOCO, "min-h-20")}
        value={descricao}
        maxLength={5000}
        onChange={(e) => setDescricao(e.target.value)}
      />
      <div className="grid grid-cols-2 gap-2">
        <input aria-label="Responsável" placeholder="Responsável" className={CAMPO_BLOCO} value={responsavel} maxLength={150} onChange={(e) => setResponsavel(e.target.value)} />
        <input aria-label="Prazo" type="date" className={cx(CAMPO_BLOCO, "[color-scheme:dark]")} value={prazo} onChange={(e) => setPrazo(e.target.value)} />
      </div>
      <div className="flex justify-end">
        <BotaoEscuro type="submit" destaque icone={Plus} disabled={descricao.trim().length < 3 || enviando}>
          Registrar na ata
        </BotaoEscuro>
      </div>
    </form>
  );
}

function PainelMemoria({ item, podeEditar, aoAtualizar }: { item: ItemPauta; podeEditar: boolean; aoAtualizar: (id: number, dados: EncaminhamentoPatch) => void }) {
  const m = item.memoria;
  if (!m) return <p className="text-sm text-telao-tinta-2">Não há conselho anterior registrado para esta turma.</p>;
  const linhas: [string, string, string, string][] = [
    ["Média geral", nota(m.antes?.media_geral), nota(m.agora?.media_geral), variacao(m.variacao_media)],
    ["Frequência", pct(m.antes?.frequencia_geral), pct(m.agora?.frequencia_geral), variacao(m.variacao_frequencia, " p.p.")],
    ["Disciplinas em risco", String(m.antes?.disciplinas_vermelho ?? "—"), String(m.agora?.disciplinas_vermelho ?? "—"), ""],
  ];
  return (
    <div className="space-y-4">
      <table className="w-full text-sm">
        <thead className="text-left text-xs text-telao-tinta-2">
          <tr>
            <th className="py-1 font-medium" />
            <th className="py-1 text-right font-medium">Antes</th>
            <th className="py-1 text-right font-medium">Agora</th>
            <th className="py-1 text-right font-medium">Variação</th>
          </tr>
        </thead>
        <tbody>
          {linhas.map(([rotulo, antes, agora, delta]) => (
            <tr key={rotulo} className="border-t border-telao-borda">
              <td className="py-1.5">{rotulo}</td>
              <td className="whitespace-nowrap py-1.5 pl-3 text-right tabular">{antes}</td>
              <td className="whitespace-nowrap py-1.5 pl-3 text-right font-semibold tabular">{agora}</td>
              <td className="whitespace-nowrap py-1.5 pl-3 text-right tabular">{delta}</td>
            </tr>
          ))}
          <tr className="border-t border-telao-borda">
            <td className="py-1.5">Situação</td>
            <td className="py-1.5 text-right">{m.antes ? <SeloSemaforo semaforo={m.antes.semaforo} /> : "—"}</td>
            <td className="py-1.5 text-right">{m.agora ? <SeloSemaforo semaforo={m.agora.semaforo} /> : "—"}</td>
            <td />
          </tr>
        </tbody>
      </table>
      <div>
        <p className="mb-2 text-sm font-semibold">Encaminhamentos do conselho anterior</p>
        {m.encaminhamentos.length === 0 ? (
          <p className="text-sm text-telao-tinta-2">Nenhum encaminhamento para este aluno no conselho anterior.</p>
        ) : (
          <ul className="space-y-2">
            {m.encaminhamentos.map((e) => (
              <ItemEncaminhamento key={e.id} e={e} podeEditar={podeEditar} podeExcluir={false} aoAtualizar={aoAtualizar} mostrarEficacia />
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

function AtaGeral({ pauta, podeEditar, aoSalvar }: { pauta: Pauta; podeEditar: boolean; aoSalvar: (texto: string) => Promise<void> }) {
  const [texto, setTexto] = useState(pauta.conselho.observacoes_gerais ?? "");
  const [salvando, setSalvando] = useState(false);
  const k = pauta.kpis;
  const alterado = texto !== (pauta.conselho.observacoes_gerais ?? "");
  return (
    <div className="space-y-4">
      <dl className="grid grid-cols-2 gap-2 text-sm">
        {(
          [
            ["Alunos", k.alunos],
            ["Risco alto", k.vermelho],
            ["Atenção", k.amarelo],
            ["Adequados", k.verde],
            ["Média da turma", nota(k.media_geral)],
            ["Frequência", pct(k.frequencia_geral)],
          ] as const
        ).map(([r, v]) => (
          <div key={r} className="rounded-lg bg-telao-2 px-3 py-2">
            <dt className="text-xs text-telao-tinta-2">{r}</dt>
            <dd className="text-xl font-bold tabular">{v}</dd>
          </div>
        ))}
      </dl>
      <label className="block text-sm font-semibold">
        Observações gerais da turma
        <textarea
          className={cx(CAMPO_BLOCO, "mt-1 min-h-48 font-normal")}
          value={texto}
          disabled={!podeEditar}
          maxLength={10000}
          onChange={(e) => setTexto(e.target.value)}
          placeholder="Registro geral do conselho: clima da turma, decisões coletivas, recados aos professores…"
        />
      </label>
      {podeEditar && (
        <div className="flex justify-end">
          <BotaoEscuro
            destaque
            icone={Save}
            disabled={!alterado || salvando}
            onClick={async () => {
              setSalvando(true);
              await aoSalvar(texto);
              setSalvando(false);
            }}
          >
            Salvar observações
          </BotaoEscuro>
        </div>
      )}
    </div>
  );
}

// ------------------------------------------------------------------ página
type AbaLateral = "ata" | "memoria" | "geral";

export function Telao() {
  const { conselhoId } = useParams();
  const id = Number(conselhoId);
  const { tem } = useSessao();
  const avisos = useNotificacoes();
  const [busca, setBusca] = useSearchParams();
  const [ordem, setOrdem] = useState<OrdemPauta>((busca.get("ordem") as OrdemPauta) || "risco");
  const [aba, setAba] = useState<AbaLateral>("ata");
  const [telaCheia, setTelaCheia] = useState(Boolean(document.fullscreenElement));
  const [confirmarConclusao, setConfirmarConclusao] = useState(false);
  const [mudandoStatus, setMudandoStatus] = useState(false);

  const recurso = useRecurso((s) => conselhos.pauta(id, ordem, { sinal: s }), [id, ordem], Number.isInteger(id) && id > 0);
  const pauta = recurso.dados;
  const itens = pauta?.itens ?? [];
  const alunoAtual = Number(busca.get("aluno")) || itens[0]?.aluno_id;
  const indice = Math.max(0, itens.findIndex((i) => i.aluno_id === alunoAtual));
  const item = itens[indice];
  const concluido = pauta?.conselho.status === "concluido";
  const podeEditar = tem("gestao", "coordenacao");
  const { exportando, exportar } = useExportar();

  // A troca de aluno vai para a URL, e o react-router aplica a navegação numa transição:
  // teclas em sequência rápida leriam o índice antigo. A posição pedida fica num ref.
  const posicao = useRef(indice);
  useEffect(() => {
    posicao.current = indice;
  }, [indice]);

  const irPara = useCallback(
    (novo: number) => {
      const i = Math.min(itens.length - 1, Math.max(0, novo));
      const alvo = itens[i];
      if (!alvo) return;
      posicao.current = i;
      setBusca(
        (b) => {
          const n = new URLSearchParams(b);
          n.set("aluno", String(alvo.aluno_id));
          return n;
        },
        { replace: true },
      );
    },
    [itens, setBusca],
  );

  useEffect(() => {
    const tecla = (e: KeyboardEvent) => {
      const alvo = e.target as HTMLElement | null;
      if (alvo && (alvo.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(alvo.tagName))) return;
      if (e.altKey || e.ctrlKey || e.metaKey) return;
      if (e.key === "ArrowRight" || e.key === "PageDown") irPara(posicao.current + 1);
      else if (e.key === "ArrowLeft" || e.key === "PageUp") irPara(posicao.current - 1);
      else if (e.key === "Home") irPara(0);
      else if (e.key === "End") irPara(itens.length - 1);
      else if (e.key.toLowerCase() === "f") void alternarTelaCheia();
      else return;
      e.preventDefault();
    };
    window.addEventListener("keydown", tecla);
    return () => window.removeEventListener("keydown", tecla);
  }, [itens.length, irPara]);

  useEffect(() => {
    const aoMudar = () => setTelaCheia(Boolean(document.fullscreenElement));
    document.addEventListener("fullscreenchange", aoMudar);
    return () => document.removeEventListener("fullscreenchange", aoMudar);
  }, []);

  useEffect(() => {
    document.title = pauta ? `Conselho ${pauta.conselho.turma.nome} · ${pauta.conselho.periodo.nome}` : "Conselho de Classe";
    return () => {
      document.title = "SIGE Conselho";
    };
  }, [pauta]);

  async function alternarTelaCheia() {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await document.documentElement.requestFullscreen();
    } catch {
      /* navegador sem permissão para tela cheia */
    }
  }

  /** Atualiza um encaminhamento em qualquer lugar da pauta (ata atual ou memória). */
  const substituir = useCallback(
    (novo: Encaminhamento | null, removerId?: number) =>
      recurso.definir((p) =>
        p && {
          ...p,
          itens: p.itens.map((it) => {
            const trocar = (lista: Encaminhamento[]) =>
              lista.filter((e) => e.id !== removerId).map((e) => (novo && e.id === novo.id ? novo : e));
            return {
              ...it,
              encaminhamentos: trocar(it.encaminhamentos),
              memoria: it.memoria && { ...it.memoria, encaminhamentos: trocar(it.memoria.encaminhamentos) },
            };
          }),
        },
      ),
    [recurso],
  );

  async function atualizarEncaminhamento(encId: number, dados: EncaminhamentoPatch) {
    try {
      substituir(await encaminhamentos.atualizar(encId, dados));
      avisos.sucesso("Encaminhamento atualizado.");
    } catch (e) {
      avisos.erro(e);
    }
  }

  async function excluirEncaminhamento(encId: number) {
    if (!window.confirm("Excluir este encaminhamento da ata?")) return;
    try {
      await encaminhamentos.excluir(encId);
      substituir(null, encId);
      avisos.sucesso("Encaminhamento excluído.");
    } catch (e) {
      avisos.erro(e);
    }
  }

  async function criarEncaminhamento(dados: { tipo: TipoEncaminhamento; descricao: string; responsavel_nome: string; prazo: string }) {
    if (!item || !pauta) return false;
    try {
      const novo = await conselhos.criarEncaminhamento(pauta.conselho.id, {
        aluno_id: item.aluno_id,
        tipo: dados.tipo,
        descricao: dados.descricao,
        responsavel_nome: dados.responsavel_nome || null,
        prazo: dados.prazo || null,
      });
      recurso.definir((p) =>
        p && {
          ...p,
          conselho: { ...p.conselho, total_encaminhamentos: p.conselho.total_encaminhamentos + 1 },
          itens: p.itens.map((it) => (it.aluno_id === novo.aluno_id ? { ...it, encaminhamentos: [...it.encaminhamentos, novo] } : it)),
        },
      );
      avisos.sucesso("Encaminhamento registrado na ata.");
      return true;
    } catch (e) {
      avisos.erro(e);
      return false;
    }
  }

  async function mudarStatus(status: StatusConselho) {
    setMudandoStatus(true);
    try {
      await conselhos.atualizar(id, { status });
      avisos.sucesso(`Conselho ${ROTULO_STATUS_CONSELHO[status].toLowerCase()}.`);
      setConfirmarConclusao(false);
      recurso.recarregar();
    } catch (e) {
      avisos.erro(e);
    } finally {
      setMudandoStatus(false);
    }
  }

  async function salvarObservacoes(texto: string) {
    try {
      const c = await conselhos.atualizar(id, { observacoes_gerais: texto.trim() || null });
      recurso.definir((p) => p && { ...p, conselho: { ...p.conselho, observacoes_gerais: c.observacoes_gerais } });
      avisos.sucesso("Observações salvas.");
    } catch (e) {
      avisos.erro(e);
    }
  }

  const contagemMemoria = useMemo(() => item?.memoria?.encaminhamentos.length ?? 0, [item]);

  return (
    <div className="flex min-h-screen flex-col bg-telao text-telao-tinta [color-scheme:dark] lg:h-screen lg:overflow-hidden">
      <header className="flex flex-wrap items-center gap-3 border-b border-telao-borda px-5 py-3">
        <Link to="/conselhos" className="inline-flex items-center gap-1.5 text-sm text-telao-tinta-2 hover:text-telao-tinta">
          <LogOut className="size-4 rotate-180" aria-hidden /> Sair do telão
        </Link>
        {pauta && (
          <div className="min-w-0">
            <h1 className="truncate text-lg font-semibold">
              Conselho de Classe · {pauta.conselho.turma.nome} · {pauta.conselho.periodo.nome}
            </h1>
            <p className="text-xs text-telao-tinta-2">
              {ROTULO_STATUS_CONSELHO[pauta.conselho.status]}
              {pauta.conselho.data_reuniao && ` · ${data(pauta.conselho.data_reuniao)}`}
              {pauta.base_dados === "congelada" ? " · dados congelados na data da reunião" : " · dados atuais"}
            </p>
          </div>
        )}
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <select aria-label="Ordem da pauta" className={cx(CAMPO_ESCURO, "h-9")} value={ordem} onChange={(e) => setOrdem(e.target.value as OrdemPauta)}>
            <option value="risco">Ordem: maior risco</option>
            <option value="chamada">Ordem: chamada</option>
            <option value="nome">Ordem: nome</option>
          </select>
          {podeEditar && pauta?.conselho.status === "planejado" && (
            <BotaoEscuro destaque icone={Play} onClick={() => mudarStatus("em_andamento")} disabled={mudandoStatus}>
              Iniciar reunião
            </BotaoEscuro>
          )}
          {podeEditar && pauta?.conselho.status === "em_andamento" && (
            <BotaoEscuro destaque icone={CheckCheck} onClick={() => setConfirmarConclusao(true)} disabled={mudandoStatus}>
              Concluir conselho
            </BotaoEscuro>
          )}
          {podeEditar && concluido && (
            <BotaoEscuro icone={Undo2} onClick={() => mudarStatus("em_andamento")} disabled={mudandoStatus}>
              Reabrir
            </BotaoEscuro>
          )}
          {pauta && (
            <BotaoEscuro
              icone={FileDown}
              ocupado={exportando !== null}
              titulo="Ata com o dossiê da turma, observações e encaminhamentos (download registrado na auditoria)"
              onClick={() => void exportar("ata", () => exportacoes.ataConselho(pauta.conselho.id))}
            >
              {exportando ? "Gerando…" : "Ata em PDF"}
            </BotaoEscuro>
          )}
          <BotaoEscuro icone={telaCheia ? Minimize : Maximize} onClick={() => void alternarTelaCheia()} titulo="Tela cheia (F)" />
        </div>
      </header>

      {recurso.erro && <p className="m-6 rounded-lg border border-critico p-4 text-sm">{mensagemDeErro(recurso.erro)}</p>}
      {!pauta && !recurso.erro && <p className="m-6 text-telao-tinta-2">Carregando pauta…</p>}
      {pauta && itens.length === 0 && <p className="m-6 text-telao-tinta-2">Nenhum aluno ativo nesta turma.</p>}

      {pauta && item && (
        <div className="grid flex-1 grid-cols-1 lg:min-h-0 lg:grid-cols-[240px_minmax(0,1fr)_400px]">
          <nav aria-label="Alunos da pauta" className="relative hidden overflow-y-auto border-r border-telao-borda py-2 lg:block">
            <ol>
              {itens.map((it, i) => (
                <li key={it.aluno_id}>
                  <button
                    type="button"
                    onClick={() => irPara(i)}
                    aria-current={i === indice ? "true" : undefined}
                    className={cx(
                      "flex w-full items-center gap-2 px-3 py-1.5 text-left text-sm",
                      i === indice ? "bg-telao-3 font-semibold text-telao-tinta" : "text-telao-tinta-2 hover:bg-telao-2",
                    )}
                  >
                    <IconeSemaforo semaforo={it.resumo.semaforo} className="size-3.5 shrink-0" />
                    <span className="truncate">{it.nome}</span>
                    {it.encaminhamentos.length > 0 && (
                      <span className="ml-auto inline-flex items-center gap-0.5 text-xs text-telao-tinta-2" title="Encaminhamentos nesta ata">
                        <NotebookPen className="size-3" aria-hidden />
                        {it.encaminhamentos.length}
                      </span>
                    )}
                  </button>
                </li>
              ))}
            </ol>
          </nav>

          <main className="relative min-w-0 px-6 py-6 lg:overflow-y-auto xl:px-10">
            <div className="mb-5 flex items-center gap-3">
              <BotaoEscuro icone={ArrowLeft} onClick={() => irPara(indice - 1)} disabled={indice === 0} titulo="Aluno anterior (←)" />
              <span className="text-sm tabular text-telao-tinta-2">
                {indice + 1} de {itens.length}
              </span>
              <BotaoEscuro icone={ArrowRight} onClick={() => irPara(indice + 1)} disabled={indice >= itens.length - 1} titulo="Próximo aluno (→)" />
              <span className="ml-2 hidden text-xs text-telao-tinta-2 md:inline">Use ← → para navegar e F para tela cheia</span>
            </div>
            <CartaoAluno item={item} pauta={pauta} />
          </main>

          <aside className="relative border-t border-telao-borda bg-telao-2/40 lg:overflow-y-auto lg:border-l lg:border-t-0">
            <div role="tablist" className="sticky top-0 z-10 flex border-b border-telao-borda bg-telao">
              {(
                [
                  ["ata", "Ata Viva", NotebookPen, item.encaminhamentos.length],
                  ["memoria", "Memória", History, contagemMemoria],
                  ["geral", "Ata geral", Save, undefined],
                ] as const
              ).map(([valor, rotulo, Icone, n]) => (
                <button
                  key={valor}
                  role="tab"
                  type="button"
                  aria-selected={aba === valor}
                  onClick={() => setAba(valor)}
                  className={cx(
                    "flex flex-1 items-center justify-center gap-1.5 border-b-2 px-2 py-3 text-sm font-medium",
                    aba === valor ? "border-marca-500 text-telao-tinta" : "border-transparent text-telao-tinta-2 hover:text-telao-tinta",
                  )}
                >
                  <Icone className="size-4" aria-hidden />
                  {rotulo}
                  {n ? <span className="rounded-full bg-telao-3 px-1.5 text-xs">{n}</span> : null}
                </button>
              ))}
            </div>
            <div className="space-y-3 p-4">
              {aba === "ata" && (
                <>
                  <p className="text-sm text-telao-tinta-2">Encaminhamentos para {item.nome.split(" ")[0]} neste conselho.</p>
                  {item.encaminhamentos.length === 0 ? (
                    <p className="text-sm text-telao-tinta-2">Nenhum encaminhamento registrado ainda.</p>
                  ) : (
                    <ul className="space-y-2">
                      {item.encaminhamentos.map((e) => (
                        <ItemEncaminhamento
                          key={e.id}
                          e={e}
                          podeEditar={podeEditar}
                          podeExcluir={podeEditar && !concluido}
                          aoAtualizar={atualizarEncaminhamento}
                          aoExcluir={excluirEncaminhamento}
                        />
                      ))}
                    </ul>
                  )}
                  {podeEditar && !concluido && <NovoEncaminhamento key={item.aluno_id} aoCriar={criarEncaminhamento} />}
                  {concluido && <p className="text-xs text-telao-tinta-2">Conselho concluído: reabra-o para incluir ou excluir encaminhamentos.</p>}
                  {!podeEditar && <p className="text-xs text-telao-tinta-2">Seu perfil acompanha a ata em modo leitura.</p>}
                </>
              )}
              {aba === "memoria" && <PainelMemoria item={item} podeEditar={podeEditar} aoAtualizar={atualizarEncaminhamento} />}
              {aba === "geral" && <AtaGeral key={pauta.conselho.id} pauta={pauta} podeEditar={podeEditar} aoSalvar={salvarObservacoes} />}
            </div>
          </aside>
        </div>
      )}

      {confirmarConclusao && (
        <Modal
          titulo="Concluir o conselho?"
          aoFechar={() => setConfirmarConclusao(false)}
          rodape={
            <>
              <Botao onClick={() => setConfirmarConclusao(false)}>Voltar</Botao>
              <Botao variante="primario" icone={CheckCheck} carregando={mudandoStatus} onClick={() => mudarStatus("concluido")}>
                Concluir
              </Botao>
            </>
          }
        >
          <p className="text-sm text-tinta">
            A ata fica fechada para novos encaminhamentos e a pauta passa a mostrar os dados como estão agora (base congelada),
            mesmo após futuras sincronizações. O acompanhamento de status e eficácia continua liberado, e o conselho pode ser
            reaberto se necessário.
          </p>
        </Modal>
      )}
    </div>
  );
}
