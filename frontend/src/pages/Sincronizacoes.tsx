import { Activity, RefreshCw, Square } from "lucide-react";
import { Fragment, useState } from "react";

import { sync } from "../api/endpoints";
import type { StatusSync, SyncJob } from "../api/tipos";
import { useAplicacao } from "../app/Contexto";
import { useSessao } from "../auth/Sessao";
import { useNotificacoes } from "../components/Notificacoes";
import { Botao, CabecalhoPagina, CaixaErro, Carregando, Cartao, Etiqueta, Vazio } from "../components/ui";
import { dataHora, duracao, inteiro, ROTULO_STATUS_SYNC } from "../lib/formato";
import { useRecurso } from "../lib/useRecurso";

const TOM: Record<StatusSync, "neutro" | "marca" | "bom" | "critico" | "alerta"> = {
  na_fila: "neutro",
  executando: "marca",
  concluida: "bom",
  falhou: "critico",
  cancelada: "alerta",
};

function descreverFiltros(job: SyncJob): string {
  if (job.tipo === "completa") return `Completa${job.filtros.ano_letivo ? ` · ${job.filtros.ano_letivo}` : ""}`;
  const partes = [];
  if (job.filtros.periodos?.length) partes.push(`períodos ${job.filtros.periodos.join(", ")}`);
  if (job.filtros.turmas?.length) partes.push(`${job.filtros.turmas.length} turma(s)`);
  return `Incremental · ${partes.join(" · ")}`;
}

export function Sincronizacoes() {
  const { syncStatus, abrirSync, versaoDados } = useAplicacao();
  const { tem } = useSessao();
  const avisos = useNotificacoes();
  const [aberto, setAberto] = useState<string | null>(null);
  const ativo = syncStatus?.em_execucao?.id ?? syncStatus?.na_fila[0]?.id;
  const lista = useRecurso((s) => sync.listar(50, { sinal: s }), [versaoDados, ativo]);

  async function cancelar(job: SyncJob) {
    try {
      await sync.cancelar(job.id);
      avisos.sucesso("Cancelamento solicitado.");
      lista.recarregar();
    } catch (e) {
      avisos.erro(e);
    }
  }

  return (
    <>
      <CabecalhoPagina
        titulo="Sincronizações"
        subtitulo="Histórico das coletas do SIGE: uma por vez, com fila e acompanhamento ao vivo."
        acoes={
          <>
            <Botao icone={RefreshCw} onClick={lista.recarregar}>
              Atualizar
            </Botao>
            {tem("gestao") && (
              <Botao variante="primario" icone={RefreshCw} onClick={() => abrirSync()}>
                Nova sincronização
              </Botao>
            )}
          </>
        }
      />
      {lista.erro && <CaixaErro erro={lista.erro} aoTentar={lista.recarregar} className="mb-4" />}
      {lista.carregando && !lista.dados && <Carregando />}
      {lista.dados && (
        <Cartao semPadding>
          {lista.dados.length === 0 ? (
            <Vazio icone={Activity} titulo="Nenhuma sincronização ainda" />
          ) : (
            <div className="relative overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="text-left text-xs text-tinta-2">
                  <tr className="border-b border-grade">
                    <th className="px-4 py-2 font-medium">Solicitada em</th>
                    <th className="px-2 py-2 font-medium">Tipo</th>
                    <th className="px-2 py-2 font-medium">Status</th>
                    <th className="px-2 py-2 font-medium">Por</th>
                    <th className="px-2 py-2 text-right font-medium">Registros</th>
                    <th className="px-2 py-2 text-right font-medium">Duração</th>
                    <th className="px-4 py-2" />
                  </tr>
                </thead>
                <tbody>
                  {lista.dados.map((j) => {
                    const emCurso = j.status === "executando" || j.status === "na_fila";
                    const e = j.estatisticas;
                    return (
                      <Fragment key={j.id}>
                        <tr className="border-b border-grade hover:bg-plano">
                          <td className="px-4 py-2.5 tabular">{dataHora(j.created_at)}</td>
                          <td className="px-2 py-2.5">
                            {descreverFiltros(j)}
                            {j.modo_coletor === "mock" && <span className="text-tinta-2"> (simulado)</span>}
                          </td>
                          <td className="px-2 py-2.5">
                            <Etiqueta tom={TOM[j.status]}>
                              {ROTULO_STATUS_SYNC[j.status]}
                              {j.status === "executando" && ` ${Math.round(j.progresso)}%`}
                            </Etiqueta>
                          </td>
                          <td className="px-2 py-2.5 text-tinta-2">{j.solicitado_por_nome ?? "—"}</td>
                          <td className="px-2 py-2.5 text-right tabular">{inteiro(e?.registros)}</td>
                          <td className="px-2 py-2.5 text-right tabular">{duracao(e?.duracao_s)}</td>
                          <td className="space-x-2 whitespace-nowrap px-4 py-2.5 text-right">
                            {emCurso ? (
                              <>
                                <Botao tamanho="sm" icone={Activity} onClick={() => abrirSync(j.id)}>
                                  Acompanhar
                                </Botao>
                                {tem("gestao") && (
                                  <Botao tamanho="sm" variante="perigo" icone={Square} onClick={() => void cancelar(j)}>
                                    Cancelar
                                  </Botao>
                                )}
                              </>
                            ) : (
                              <Botao tamanho="sm" variante="fantasma" onClick={() => setAberto(aberto === j.id ? null : j.id)}>
                                {aberto === j.id ? "Ocultar" : "Detalhes"}
                              </Botao>
                            )}
                          </td>
                        </tr>
                        {aberto === j.id && (
                          <tr className="border-b border-grade bg-plano/60">
                            <td colSpan={7} className="px-4 py-3 text-sm">
                              {j.mensagem_erro && <p className="mb-2 text-critico-texto">{j.mensagem_erro}</p>}
                              {e ? (
                                <>
                                  <p>
                                    {inteiro(e.turmas)} turmas · {inteiro(e.alunos)} alunos · {inteiro(e.disciplinas)} disciplinas ·{" "}
                                    {inteiro(e.periodos)} período(s) · {inteiro(e.registros)} registros
                                  </p>
                                  {e.avisos && e.avisos.length > 0 && (
                                    <ul className="mt-2 list-disc space-y-0.5 pl-5 text-xs text-tinta-2">
                                      {e.avisos.map((a) => (
                                        <li key={a}>{a}</li>
                                      ))}
                                      {(e.total_avisos ?? 0) > e.avisos.length && <li>… e mais {(e.total_avisos ?? 0) - e.avisos.length} aviso(s).</li>}
                                    </ul>
                                  )}
                                </>
                              ) : (
                                <p className="text-tinta-2">Sem estatísticas registradas.</p>
                              )}
                              <p className="mt-2 text-xs text-tinta-2">
                                Início {dataHora(j.iniciado_em)} · Fim {dataHora(j.finalizado_em)} · ID {j.id}
                              </p>
                            </td>
                          </tr>
                        )}
                      </Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </Cartao>
      )}
    </>
  );
}
