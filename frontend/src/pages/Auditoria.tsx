import { ChevronLeft, ChevronRight, ScrollText, ShieldAlert } from "lucide-react";
import { useEffect, useState } from "react";

import { auditoria } from "../api/endpoints";
import type { AcaoAuditoria, RegistroAuditoria } from "../api/tipos";
import { BarraFiltros, FiltroRotulo } from "../components/Filtros";
import { Botao, CabecalhoPagina, CaixaErro, Carregando, Cartao, Entrada, Etiqueta, Selecao, Vazio } from "../components/ui";
import { dataHora, opcoes, ROTULO_ACAO } from "../lib/formato";
import { useRecurso } from "../lib/useRecurso";

const POR_PAGINA = 50;

function resumoDetalhes(r: RegistroAuditoria): string {
  if (!r.detalhes) return "";
  return Object.entries(r.detalhes)
    .filter(([, v]) => v !== null && v !== undefined && v !== "")
    .slice(0, 4)
    .map(([k, v]) => `${k}: ${typeof v === "object" ? JSON.stringify(v) : String(v)}`)
    .join(" · ");
}

export function Auditoria() {
  const [acao, setAcao] = useState<AcaoAuditoria | "">("");
  const [email, setEmail] = useState("");
  const [emailAplicado, setEmailAplicado] = useState("");
  const [nominais, setNominais] = useState(false);
  const [pagina, setPagina] = useState(0);

  useEffect(() => {
    const t = setTimeout(() => setEmailAplicado(email.trim()), 400);
    return () => clearTimeout(t);
  }, [email]);
  useEffect(() => {
    setPagina(0);
  }, [acao, emailAplicado, nominais]);

  const lista = useRecurso(
    (s) =>
      auditoria.listar(
        {
          acao: acao ? [acao] : undefined,
          usuario_email: emailAplicado || undefined,
          apenas_nominais: nominais || undefined,
          limite: POR_PAGINA,
          deslocamento: pagina * POR_PAGINA,
        },
        { sinal: s },
      ),
    [acao, emailAplicado, nominais, pagina],
  );
  const total = lista.dados?.total ?? 0;
  const paginas = Math.max(1, Math.ceil(total / POR_PAGINA));

  return (
    <>
      <CabecalhoPagina
        titulo="Auditoria LGPD"
        subtitulo="Registro somente-inclusão de acessos, sincronizações, mudanças de cadastro e exportações de dados nominais."
      />
      <BarraFiltros>
        <FiltroRotulo rotulo="Ação">
          <Selecao className="h-9 w-56" value={acao} onChange={(e) => setAcao(e.target.value as AcaoAuditoria | "")}>
            <option value="">Todas as ações</option>
            {opcoes(ROTULO_ACAO).map((o) => (
              <option key={o.valor} value={o.valor}>
                {o.rotulo}
              </option>
            ))}
          </Selecao>
        </FiltroRotulo>
        <FiltroRotulo rotulo="E-mail do usuário">
          <Entrada className="h-9 w-64" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="contém…" />
        </FiltroRotulo>
        <label className="flex h-9 items-center gap-2 text-sm">
          <input type="checkbox" checked={nominais} onChange={(e) => setNominais(e.target.checked)} />
          Só eventos com dados nominais
        </label>
      </BarraFiltros>
      {lista.erro && <CaixaErro erro={lista.erro} aoTentar={lista.recarregar} className="mb-4" />}
      {lista.carregando && !lista.dados && <Carregando />}
      {lista.dados && (
        <Cartao semPadding>
          {lista.dados.itens.length === 0 ? (
            <Vazio icone={ScrollText} titulo="Nenhum registro encontrado" />
          ) : (
            <>
              <div className="relative overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="text-left text-xs text-tinta-2">
                    <tr className="border-b border-grade">
                      <th className="px-4 py-2 font-medium">Data</th>
                      <th className="px-2 py-2 font-medium">Usuário</th>
                      <th className="px-2 py-2 font-medium">Ação</th>
                      <th className="px-2 py-2 font-medium">Recurso</th>
                      <th className="px-2 py-2 font-medium">Detalhes</th>
                      <th className="px-4 py-2 font-medium">IP</th>
                    </tr>
                  </thead>
                  <tbody>
                    {lista.dados.itens.map((r) => (
                      <tr key={r.id} className="border-b border-grade align-top last:border-0">
                        <td className="whitespace-nowrap px-4 py-2 tabular">{dataHora(r.created_at)}</td>
                        <td className="px-2 py-2">{r.usuario_email ?? <span className="text-tinta-2">—</span>}</td>
                        <td className="px-2 py-2">
                          <span className="inline-flex flex-wrap items-center gap-1">
                            <Etiqueta tom={r.acao === "login_falha" ? "critico" : "neutro"}>{ROTULO_ACAO[r.acao]}</Etiqueta>
                            {r.contem_dados_nominais && (
                              <Etiqueta tom="alerta">
                                <ShieldAlert className="size-3" aria-hidden /> nominal
                              </Etiqueta>
                            )}
                          </span>
                        </td>
                        <td className="px-2 py-2 text-xs text-tinta-2">
                          {r.recurso_tipo ? `${r.recurso_tipo}${r.recurso_id ? ` #${r.recurso_id.slice(0, 12)}` : ""}` : "—"}
                        </td>
                        <td className="max-w-md px-2 py-2 text-xs text-tinta-2">
                          <span className="line-clamp-2" title={resumoDetalhes(r)}>
                            {resumoDetalhes(r) || "—"}
                          </span>
                        </td>
                        <td className="px-4 py-2 text-xs tabular text-tinta-2">{r.ip ?? "—"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="flex items-center justify-between border-t border-grade px-4 py-2.5 text-sm text-tinta-2">
                <span>
                  {total} registro(s) · página {pagina + 1} de {paginas}
                </span>
                <div className="flex gap-2">
                  <Botao tamanho="sm" icone={ChevronLeft} disabled={pagina === 0} onClick={() => setPagina((p) => p - 1)}>
                    Anterior
                  </Botao>
                  <Botao tamanho="sm" icone={ChevronRight} disabled={pagina + 1 >= paginas} onClick={() => setPagina((p) => p + 1)}>
                    Próxima
                  </Botao>
                </div>
              </div>
            </>
          )}
        </Cartao>
      )}
    </>
  );
}
