import { CalendarX2, ClipboardList } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router";

import { encaminhamentos, exportacoes, type FiltroEncaminhamentos } from "../api/endpoints";
import type { EncaminhamentoLista, EncaminhamentoPatch, StatusEncaminhamento } from "../api/tipos";
import { useAplicacao } from "../app/Contexto";
import { useSessao } from "../auth/Sessao";
import { ICONE_PLANILHA, MenuExportar } from "../components/Exportar";
import { BarraFiltros, FiltroRotulo } from "../components/Filtros";
import { useNotificacoes } from "../components/Notificacoes";
import { CabecalhoPagina, CaixaErro, Carregando, Cartao, Etiqueta, Indicador, Selecao, Vazio, cx } from "../components/ui";
import { data, opcoes, ROTULO_EFICACIA, ROTULO_STATUS_ENC, ROTULO_TIPO_ENC } from "../lib/formato";
import { useRecurso } from "../lib/useRecurso";

type FiltroStatus = "abertos" | "todos" | StatusEncaminhamento;

const STATUS_DO_FILTRO: Record<FiltroStatus, StatusEncaminhamento[] | undefined> = {
  abertos: ["pendente", "em_andamento"],
  todos: undefined,
  pendente: ["pendente"],
  em_andamento: ["em_andamento"],
  concluido: ["concluido"],
  cancelado: ["cancelado"],
};

export function Relatorios() {
  const { turmas, ano, versaoDados } = useAplicacao();
  const { tem } = useSessao();
  const avisos = useNotificacoes();
  const [status, setStatus] = useState<FiltroStatus>("abertos");
  const [turmaId, setTurmaId] = useState<number | undefined>();
  const [vencidos, setVencidos] = useState(false);
  const podeEditar = tem("gestao", "coordenacao");

  // O mesmo filtro alimenta a tabela e as exportações: o arquivo traz exatamente o que está na tela.
  const filtro: FiltroEncaminhamentos = {
    status: STATUS_DO_FILTRO[status],
    turma_id: turmaId,
    ano_letivo: ano ?? undefined,
    apenas_vencidos: vencidos || undefined,
  };
  const lista = useRecurso(
    (s) => encaminhamentos.listar(filtro, { sinal: s }),
    [status, turmaId, ano, vencidos, versaoDados],
    ano !== null,
  );
  const itens = lista.dados ?? [];
  const total = itens.length;
  const vencidosQtd = itens.filter((e) => e.vencido).length;
  const semResponsavel = itens.filter((e) => !e.responsavel_nome).length;

  async function atualizar(e: EncaminhamentoLista, dados: EncaminhamentoPatch) {
    try {
      const novo = await encaminhamentos.atualizar(e.id, dados);
      lista.definir((l) => l?.map((x) => (x.id === e.id ? { ...x, ...novo } : x)));
      avisos.sucesso("Encaminhamento atualizado.");
    } catch (err) {
      avisos.erro(err);
    }
  }

  return (
    <>
      <CabecalhoPagina
        titulo="Central de relatórios"
        subtitulo="Acompanhamento dos encaminhamentos decididos nos Conselhos de Classe."
        acoes={
          <MenuExportar
            rotulo="Exportar lista"
            opcoes={[
              {
                chave: "xlsx",
                rotulo: "Planilha Excel",
                descricao: "Encaminhamentos com os filtros atuais, prazos e eficácia",
                icone: ICONE_PLANILHA,
                acao: () => exportacoes.encaminhamentos("xlsx", filtro),
              },
              {
                chave: "csv",
                rotulo: "CSV",
                descricao: "Separado por ponto e vírgula, abre direto no Excel",
                icone: ICONE_PLANILHA,
                acao: () => exportacoes.encaminhamentos("csv", filtro),
              },
            ]}
          />
        }
      />

      <BarraFiltros>
        <FiltroRotulo rotulo="Status">
          <Selecao className="h-9 w-48" value={status} onChange={(e) => setStatus(e.target.value as FiltroStatus)}>
            <option value="abertos">Em aberto</option>
            <option value="todos">Todos</option>
            {opcoes(ROTULO_STATUS_ENC).map((o) => (
              <option key={o.valor} value={o.valor}>
                {o.rotulo}
              </option>
            ))}
          </Selecao>
        </FiltroRotulo>
        <FiltroRotulo rotulo="Turma">
          <Selecao className="h-9 w-52" value={turmaId ?? ""} onChange={(e) => setTurmaId(Number(e.target.value) || undefined)}>
            <option value="">Todas as turmas</option>
            {turmas.map((t) => (
              <option key={t.id} value={t.id}>
                {t.nome}
              </option>
            ))}
          </Selecao>
        </FiltroRotulo>
        <label className="flex h-9 items-center gap-2 text-sm">
          <input type="checkbox" checked={vencidos} onChange={(e) => setVencidos(e.target.checked)} />
          Só prazos vencidos
        </label>
      </BarraFiltros>

      <div className="mb-5 grid grid-cols-3 gap-3">
        <Indicador rotulo="Encaminhamentos no filtro" valor={total} icone={ClipboardList} />
        <Indicador rotulo="Prazos vencidos" valor={vencidosQtd} icone={CalendarX2} tom={vencidosQtd ? "vermelho" : undefined} />
        <Indicador rotulo="Sem responsável" valor={semResponsavel} />
      </div>

      {lista.erro && <CaixaErro erro={lista.erro} aoTentar={lista.recarregar} className="mb-4" />}
      {lista.carregando && !lista.dados && <Carregando />}
      {lista.dados && (
        <Cartao semPadding>
          {itens.length === 0 ? (
            <Vazio icone={ClipboardList} titulo="Nenhum encaminhamento neste filtro">
              Os encaminhamentos são registrados na Ata Viva, durante o Conselho de Classe.
            </Vazio>
          ) : (
            <div className="relative overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="text-left text-xs text-tinta-2">
                  <tr className="border-b border-grade">
                    <th className="px-4 py-2 font-medium">Aluno</th>
                    <th className="px-2 py-2 font-medium">Encaminhamento</th>
                    <th className="px-2 py-2 font-medium">Responsável</th>
                    <th className="px-2 py-2 font-medium">Prazo</th>
                    <th className="px-2 py-2 font-medium">Status</th>
                    <th className="px-4 py-2 font-medium">Eficácia</th>
                  </tr>
                </thead>
                <tbody>
                  {itens.map((e) => (
                    <tr key={e.id} className="border-b border-grade align-top last:border-0">
                      <td className="px-4 py-2.5">
                        <Link to={`/alunos/${e.aluno_id}?turma=${e.turma_id}`} className="font-medium text-marca-700 hover:underline">
                          {e.aluno_nome}
                        </Link>
                        <p className="text-xs text-tinta-2">
                          <Link to={`/conselhos/${e.conselho_id}/telao?aluno=${e.aluno_id}`} className="hover:underline">
                            {e.turma_nome} · {e.periodo_nome}
                          </Link>
                        </p>
                      </td>
                      <td className="max-w-md px-2 py-2.5">
                        <p className="font-medium">{ROTULO_TIPO_ENC[e.tipo]}</p>
                        <p className="line-clamp-2 text-tinta-2" title={e.descricao}>
                          {e.descricao}
                        </p>
                      </td>
                      <td className="px-2 py-2.5">{e.responsavel_nome ?? <span className="text-tinta-2">—</span>}</td>
                      <td className={cx("px-2 py-2.5 tabular", e.vencido && "font-semibold text-critico-texto")}>
                        {data(e.prazo)}
                        {e.vencido && <Etiqueta tom="critico" className="ml-1">vencido</Etiqueta>}
                      </td>
                      <td className="px-2 py-2.5">
                        <Selecao
                          aria-label={`Status do encaminhamento de ${e.aluno_nome}`}
                          className="h-8 w-40"
                          value={e.status}
                          disabled={!podeEditar}
                          onChange={(ev) => void atualizar(e, { status: ev.target.value as StatusEncaminhamento })}
                        >
                          {opcoes(ROTULO_STATUS_ENC).map((o) => (
                            <option key={o.valor} value={o.valor}>
                              {o.rotulo}
                            </option>
                          ))}
                        </Selecao>
                      </td>
                      <td className="px-4 py-2.5">
                        <Selecao
                          aria-label={`Eficácia do encaminhamento de ${e.aluno_nome}`}
                          className="h-8 w-44"
                          value={e.eficacia}
                          disabled={!podeEditar}
                          onChange={(ev) => void atualizar(e, { eficacia: ev.target.value as EncaminhamentoLista["eficacia"] })}
                        >
                          {opcoes(ROTULO_EFICACIA).map((o) => (
                            <option key={o.valor} value={o.valor}>
                              {o.rotulo}
                            </option>
                          ))}
                        </Selecao>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Cartao>
      )}
    </>
  );
}
