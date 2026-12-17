import { ArrowRight, Check, ClipboardCopy, ExternalLink, FileText, Link2, PlayCircle, PlugZap } from "lucide-react";
import { useMemo, useState } from "react";
import { useNavigate } from "react-router";

import { Aviso, Botao, CabecalhoPagina, CaixaErro, Cartao, Etiqueta } from "../componentes/ui";
import { useSessao } from "../estado/Sessao";
import { ErroSige } from "../sige/cliente";
import { ROTULO_REDE } from "../sige/login";
import { mapaComoTexto, mapearPagina, type LinkMapa } from "../sige/mapa";
import { pareceSessaoExpirada, verificarPagina } from "../sige/paginas";

export function Conectado() {
  const { sige, abrirExemplo, abrirPaginaSige, voltarPaginaSige, sair } = useSessao();
  const navegar = useNavigate();
  const [abrindo, setAbrindo] = useState<string | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [copiado, setCopiado] = useState(false);

  const mapas = useMemo(() => (sige ? sige.paginas.map(mapearPagina) : []), [sige]);
  if (!sige) return null;
  const atual = mapas.at(-1);
  const paginaAtual = sige.paginas.at(-1);

  async function abrir(link: LinkMapa) {
    if (!sige || !link.caminho || abrindo) return;
    setErro(null);
    setAbrindo(link.caminho);
    try {
      const pagina = await sige.cliente.pedir({ metodo: "GET", caminho: link.caminho, referencia: paginaAtual?.url });
      verificarPagina(pagina);
      if (pareceSessaoExpirada(pagina)) {
        sair("A sessão do SIGE expirou. Entre de novo para continuar.");
        navegar("/");
        return;
      }
      abrirPaginaSige(pagina);
      setCopiado(false);
    } catch (e) {
      setErro(e instanceof ErroSige || e instanceof Error ? e.message : "Não foi possível abrir a página.");
    } finally {
      setAbrindo(null);
    }
  }

  async function copiar() {
    try {
      await navigator.clipboard.writeText(mapaComoTexto(mapas));
      setCopiado(true);
    } catch {
      setErro("O navegador não deixou copiar. Selecione o texto do mapa e copie com Ctrl+C.");
    }
  }

  const linkComAbrir = (l: LinkMapa, i: number) => (
    <li key={`${l.destino}-${i}`} className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-grade py-2 last:border-0">
      <span className="min-w-40 font-medium text-tinta">{l.texto}</span>
      <code className="flex-1 break-all text-xs text-tinta-2">{l.destino}</code>
      {l.caminho ? (
        <Botao tamanho="sm" variante="secundario" icone={ExternalLink} carregando={abrindo === l.caminho} onClick={() => void abrir(l)}>
          Abrir
        </Botao>
      ) : (
        <span className="text-xs text-tinta-2">não abre pelo painel</span>
      )}
    </li>
  );

  return (
    <div className="flex flex-col gap-6">
      <CabecalhoPagina
        titulo="Conectado ao SIGE"
        subtitulo={
          <>
            Usuário <strong className="text-tinta">{sige.usuario}</strong> · {ROTULO_REDE[sige.rede]} · desde{" "}
            {sige.conectadoEm.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}
          </>
        }
        acoes={<Etiqueta tom="bom"><PlugZap className="size-3.5" aria-hidden /> Sessão ativa nesta aba</Etiqueta>}
      />

      <Aviso>
        <p>
          <strong>O login funcionou.</strong> A leitura automática das turmas, notas e faltas ainda está em desenvolvimento. Por enquanto você
          pode ver os painéis com dados de exemplo e, se quiser ajudar, copiar o mapa das páginas do SIGE abaixo para o desenvolvedor.
        </p>
        <div className="mt-3">
          <Botao
            variante="primario"
            icone={PlayCircle}
            onClick={() => {
              abrirExemplo();
              navegar("/turmas");
            }}
          >
            Ver painéis com dados de exemplo
          </Botao>
        </div>
      </Aviso>

      <Cartao
        titulo="Mapa das páginas do SIGE"
        subtitulo="A estrutura das páginas (links, formulários, tabelas) sem os dados: números longos, datas, CPF, e-mails e textos que parecem nomes são ocultados."
        acoes={
          <Botao variante="secundario" icone={copiado ? Check : ClipboardCopy} onClick={() => void copiar()}>
            {copiado ? "Copiado" : `Copiar mapa (${mapas.length} ${mapas.length === 1 ? "página" : "páginas"})`}
          </Botao>
        }
      >
        <nav aria-label="Páginas abertas" className="mb-4 flex flex-wrap items-center gap-1 text-sm">
          {mapas.map((m, i) => (
            <span key={i} className="inline-flex items-center gap-1">
              {i > 0 && <ArrowRight className="size-3.5 text-eixo" aria-hidden />}
              {i === mapas.length - 1 ? (
                <span aria-current="page" className="font-medium text-tinta">
                  {m.titulo ?? m.url}
                </span>
              ) : (
                <button type="button" className="text-marca-700 underline" onClick={() => voltarPaginaSige(i)}>
                  {m.titulo ?? m.url}
                </button>
              )}
            </span>
          ))}
        </nav>
        <p className="mb-4 text-sm text-tinta-2">
          Abra só páginas de <strong>consulta</strong> (menus, listas, relatórios). Links como “Sair” ou “Excluir” não abrem por aqui. Antes de
          enviar o texto copiado, confira se não sobrou nenhum dado pessoal.
        </p>
        {erro && <CaixaErro erro={erro} className="mb-4" />}

        {atual && (
          <div className="flex flex-col gap-5">
            <p className="text-sm">
              <FileText className="mr-1 inline size-4 text-tinta-2" aria-hidden />
              Página atual: <code className="text-xs">{atual.url}</code>
            </p>
            {atual.frames.length > 0 && (
              <section aria-label="Frames">
                <h3 className="mb-1 text-sm font-semibold text-tinta">Partes da página (frames)</h3>
                <ul>{atual.frames.map(linkComAbrir)}</ul>
              </section>
            )}
            <section aria-label="Links">
              <h3 className="mb-1 text-sm font-semibold text-tinta">
                <Link2 className="mr-1 inline size-4" aria-hidden />
                Links ({atual.links.length})
              </h3>
              {atual.links.length ? <ul className="max-h-[32rem] overflow-y-auto">{atual.links.map(linkComAbrir)}</ul> : <p className="text-sm text-tinta-2">Nenhum link.</p>}
            </section>
            {atual.formularios.length > 0 && (
              <section aria-label="Formulários">
                <h3 className="mb-1 text-sm font-semibold text-tinta">Formulários</h3>
                <ul className="flex flex-col gap-2 text-sm">
                  {atual.formularios.map((f, i) => (
                    <li key={i} className="rounded-lg border border-grade p-3">
                      <p className="font-medium">
                        {f.nome ?? "(sem nome)"} <span className="text-tinta-2">· {f.metodo} → </span>
                        <code className="text-xs">{f.acao}</code>
                      </p>
                      <p className="mt-1 text-xs text-tinta-2">Campos: {f.campos.join(" · ") || "nenhum"}</p>
                    </li>
                  ))}
                </ul>
              </section>
            )}
            {atual.tabelas.length > 0 && (
              <section aria-label="Tabelas">
                <h3 className="mb-1 text-sm font-semibold text-tinta">Tabelas com dados</h3>
                <ul className="list-disc pl-5 text-sm">
                  {atual.tabelas.map((t, i) => (
                    <li key={i}>
                      {t.linhas} linhas × {t.colunas} colunas{t.cabecalho.length ? `: ${t.cabecalho.join(" | ")}` : ""}
                    </li>
                  ))}
                </ul>
              </section>
            )}
          </div>
        )}
      </Cartao>
    </div>
  );
}
