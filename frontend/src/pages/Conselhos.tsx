import { MonitorPlay, Plus, Presentation } from "lucide-react";
import { useState, type FormEvent } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";

import { ErroApi } from "../api/cliente";
import { catalogo, conselhos, exportacoes } from "../api/endpoints";
import type { StatusConselho } from "../api/tipos";
import { useAplicacao } from "../app/Contexto";
import { useSessao } from "../auth/Sessao";
import { ICONE_PDF, useExportar } from "../components/Exportar";
import { BarraFiltros, FiltroRotulo } from "../components/Filtros";
import { useNotificacoes } from "../components/Notificacoes";
import { Botao, CabecalhoPagina, LinkBotao, CaixaErro, Campo, Carregando, Cartao, Entrada, Etiqueta, Modal, Selecao, Vazio } from "../components/ui";
import { data, ROTULO_STATUS_CONSELHO } from "../lib/formato";
import { useRecurso } from "../lib/useRecurso";

const TOM_STATUS: Record<StatusConselho, "neutro" | "marca" | "bom"> = {
  planejado: "neutro",
  em_andamento: "marca",
  concluido: "bom",
};

function NovoConselho({ turmaInicial, aoFechar }: { turmaInicial?: number; aoFechar: () => void }) {
  const { turmas, ano } = useAplicacao();
  const navegar = useNavigate();
  const avisos = useNotificacoes();
  const periodos = useRecurso((s) => catalogo.periodos(ano ?? undefined, { sinal: s }), [ano]);
  const [turmaId, setTurmaId] = useState<number | "">(turmaInicial ?? "");
  const [periodoId, setPeriodoId] = useState<number | "">("");
  const [dataReuniao, setDataReuniao] = useState("");
  const [erro, setErro] = useState<unknown>(null);
  const [enviando, setEnviando] = useState(false);

  async function enviar(e: FormEvent) {
    e.preventDefault();
    if (!turmaId || !periodoId) return;
    setErro(null);
    setEnviando(true);
    try {
      const c = await conselhos.criar({ turma_id: turmaId, periodo_id: periodoId, data_reuniao: dataReuniao || null });
      avisos.sucesso(`Conselho do ${c.turma.nome} (${c.periodo.nome}) criado.`);
      navegar(`/conselhos/${c.id}/telao`);
    } catch (err) {
      setErro(err);
    } finally {
      setEnviando(false);
    }
  }

  return (
    <Modal
      titulo="Novo Conselho de Classe"
      aoFechar={aoFechar}
      rodape={
        <>
          <Botao onClick={aoFechar}>Cancelar</Botao>
          <Botao type="submit" form="form-conselho" variante="primario" carregando={enviando} disabled={!turmaId || !periodoId}>
            Criar e abrir o telão
          </Botao>
        </>
      }
    >
      <form id="form-conselho" onSubmit={enviar} className="space-y-4">
        {Boolean(erro) && <CaixaErro erro={erro} />}
        <Campo rotulo="Turma">
          {(p) => (
            <Selecao {...p} value={turmaId} onChange={(e) => setTurmaId(Number(e.target.value) || "")}>
              <option value="">Selecione…</option>
              {turmas.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.nome}
                </option>
              ))}
            </Selecao>
          )}
        </Campo>
        <Campo rotulo="Período letivo" erro={erro instanceof ErroApi && erro.codigo === "periodo_invalido" ? erro.message : undefined}>
          {(p) => (
            <Selecao {...p} value={periodoId} onChange={(e) => setPeriodoId(Number(e.target.value) || "")}>
              <option value="">Selecione…</option>
              {periodos.dados?.map((pe) => (
                <option key={pe.id} value={pe.id}>
                  {pe.nome}
                  {pe.encerrado ? "" : " (em curso)"}
                </option>
              ))}
            </Selecao>
          )}
        </Campo>
        <Campo rotulo="Data da reunião" dica="Opcional.">
          {(p) => <Entrada {...p} type="date" value={dataReuniao} onChange={(e) => setDataReuniao(e.target.value)} />}
        </Campo>
      </form>
    </Modal>
  );
}

export function Conselhos() {
  const { turmas, ano, versaoDados } = useAplicacao();
  const { tem } = useSessao();
  const [busca, setBusca] = useSearchParams();
  const turmaId = Number(busca.get("turma")) || undefined;
  const [criando, setCriando] = useState(false);
  const { exportando, exportar } = useExportar();

  const lista = useRecurso(
    (s) => conselhos.listar({ turma_id: turmaId, ano_letivo: ano ?? undefined }, { sinal: s }),
    [turmaId, ano, versaoDados],
    ano !== null,
  );
  const podeCriar = tem("gestao", "coordenacao");

  return (
    <>
      <CabecalhoPagina
        titulo="Conselhos de Classe"
        subtitulo="Agende o conselho, conduza a reunião no Modo Telão e registre os encaminhamentos na Ata Viva."
        acoes={
          podeCriar && (
            <Botao variante="primario" icone={Plus} onClick={() => setCriando(true)} disabled={!turmas.length}>
              Novo conselho
            </Botao>
          )
        }
      />
      <BarraFiltros>
        <FiltroRotulo rotulo="Turma">
          <Selecao
            className="h-9 w-56"
            value={turmaId ?? ""}
            onChange={(e) =>
              setBusca((b) => {
                const n = new URLSearchParams(b);
                if (e.target.value) n.set("turma", e.target.value);
                else n.delete("turma");
                return n;
              })
            }
          >
            <option value="">Todas as turmas</option>
            {turmas.map((t) => (
              <option key={t.id} value={t.id}>
                {t.nome}
              </option>
            ))}
          </Selecao>
        </FiltroRotulo>
      </BarraFiltros>

      {lista.erro && <CaixaErro erro={lista.erro} aoTentar={lista.recarregar} className="mb-4" />}
      {lista.carregando && !lista.dados && <Carregando />}
      {lista.dados && (
        <Cartao semPadding>
          {lista.dados.length === 0 ? (
            <Vazio
              icone={Presentation}
              titulo="Nenhum conselho registrado"
              acao={
                podeCriar && turmas.length > 0 ? (
                  <Botao variante="primario" icone={Plus} onClick={() => setCriando(true)}>
                    Criar o primeiro conselho
                  </Botao>
                ) : undefined
              }
            >
              {turmas.length === 0 ? "Sincronize os dados do SIGE para cadastrar as turmas." : "Crie um conselho para uma turma e um período."}
            </Vazio>
          ) : (
            <div className="relative overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="text-left text-xs text-tinta-2">
                  <tr className="border-b border-grade">
                    <th className="px-4 py-2 font-medium">Turma</th>
                    <th className="px-2 py-2 font-medium">Período</th>
                    <th className="px-2 py-2 font-medium">Reunião</th>
                    <th className="px-2 py-2 font-medium">Status</th>
                    <th className="px-2 py-2 text-right font-medium">Encaminhamentos</th>
                    <th className="hidden px-2 py-2 font-medium xl:table-cell">Criado por</th>
                    <th className="px-4 py-2">
                      <span className="sr-only">Ações</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {lista.dados.map((c) => (
                    <tr key={c.id} className="border-b border-grade last:border-0 hover:bg-plano">
                      <td className="whitespace-nowrap px-4 py-2.5">
                        <Link to={`/turmas/${c.turma.id}`} className="font-medium text-marca-700 hover:underline">
                          {c.turma.nome}
                        </Link>
                      </td>
                      <td className="whitespace-nowrap px-2 py-2.5">{c.periodo.nome}</td>
                      <td className="px-2 py-2.5 tabular">{data(c.data_reuniao)}</td>
                      <td className="px-2 py-2.5">
                        <Etiqueta tom={TOM_STATUS[c.status]}>{ROTULO_STATUS_CONSELHO[c.status]}</Etiqueta>
                      </td>
                      <td className="px-2 py-2.5 text-right tabular">
                        {c.total_encaminhamentos}
                        {c.encaminhamentos_pendentes > 0 && <span className="text-tinta-2"> ({c.encaminhamentos_pendentes} em aberto)</span>}
                      </td>
                      <td className="hidden px-2 py-2.5 text-tinta-2 xl:table-cell">{c.criado_por_nome ?? "—"}</td>
                      <td className="whitespace-nowrap px-4 py-2.5">
                        <div className="flex items-center justify-end gap-2">
                          <Botao
                            tamanho="sm"
                            icone={ICONE_PDF}
                            carregando={exportando === `ata-${c.id}`}
                            aria-label={`Ata em PDF do conselho do ${c.turma.nome}, ${c.periodo.nome}`}
                            title="Ata em PDF (download registrado na auditoria)"
                            onClick={() => void exportar(`ata-${c.id}`, () => exportacoes.ataConselho(c.id))}
                          >
                            PDF
                          </Botao>
                          <LinkBotao
                            to={`/conselhos/${c.id}/telao`}
                            tamanho="sm"
                            icone={MonitorPlay}
                            variante={c.status === "concluido" ? "secundario" : "primario"}
                          >
                            {c.status === "concluido" ? "Ver ata" : "Abrir telão"}
                          </LinkBotao>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Cartao>
      )}
      {criando && <NovoConselho turmaInicial={turmaId} aoFechar={() => setCriando(false)} />}
    </>
  );
}
