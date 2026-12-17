import { ArrowRight, Check, CircleAlert, ClipboardCopy, ExternalLink, FileText, Link2, PlugZap, RefreshCw, ScanSearch, Users } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { useNavigate } from "react-router";

import { BarraProgresso, Botao, CabecalhoPagina, CaixaErro, Campo, Cartao, Entrada as CampoTexto, Etiqueta } from "../componentes/ui";
import { useSessao } from "../estado/Sessao";
import { ErroSige, type PaginaSige, type ScriptSige } from "../sige/cliente";
import { ROTULO_REDE, usuarioMascarado } from "../sige/login";
import { caminhoDigitado, ehScript, mapaComoTexto, mapearPagina, mascarar, scriptsDaPagina, textoSeguro, type LinkMapa } from "../sige/mapa";
import { CAMINHO_MAPA_NOTAS, testarLeitura, testeComoTexto, type PassoTeste } from "../sige/mapaNotas";
import { ehTelaLogin, pareceSessaoExpirada, verificarPagina } from "../sige/paginas";

/** Andamento da leitura automática das notas, que começa logo depois do login. */
function LeituraDasNotas() {
  const { coleta, dados, lerDeNovo } = useSessao();
  const navegar = useNavigate();
  if (!coleta) return null;
  const turmas = dados?.origem === "sige" ? dados.turmas : [];
  const estudantes = turmas.reduce((soma, t) => soma + t.alunos.length, 0);
  const pronta = coleta.situacao === "pronta";
  const verTurmas =
    turmas.length > 0 ? (
      <Botao variante={pronta ? "primario" : "secundario"} icone={Users} onClick={() => navegar("/turmas")}>
        {pronta ? "Ver as turmas" : `Ver as turmas já lidas (${turmas.length})`}
      </Botao>
    ) : undefined;

  if (coleta.situacao === "falhou") {
    return (
      <Cartao titulo="Leitura das notas" acoes={verTurmas}>
        <CaixaErro erro={coleta.erro} aoTentar={lerDeNovo} />
      </Cartao>
    );
  }
  if (pronta) {
    return (
      <Cartao
        titulo="Notas lidas do SIGE"
        subtitulo={`${turmas.length} ${turmas.length === 1 ? "turma" : "turmas"} e ${estudantes} estudantes, de todos os períodos já iniciados.`}
        acoes={verTurmas}
      >
        <p className="text-sm text-tinta-2">
          O Mapa de Notas do SIGE traz só as notas: a frequência e o limite de faltas ficam em branco.{" "}
          <button type="button" onClick={lerDeNovo} className="inline-flex items-center gap-1 font-medium text-marca-700 underline">
            <RefreshCw className="size-3.5" aria-hidden /> Ler de novo
          </button>
        </p>
      </Cartao>
    );
  }
  const andamento = coleta.total ? (coleta.feitos * 100) / coleta.total : 0;
  return (
    <Cartao
      titulo="Lendo as notas no SIGE"
      subtitulo="O painel baixa o Mapa de Notas de cada turma e período, com uma pausa entre os pedidos para não sobrecarregar o SIGE. Cada turma aparece no painel assim que fica pronta."
      acoes={verTurmas}
    >
      <div className="flex flex-col gap-2" aria-live="polite">
        <BarraProgresso valor={andamento} rotulo="Andamento da leitura das notas" />
        <p className="text-sm text-tinta-2">
          {coleta.totalTurmas
            ? `Turma ${Math.min(coleta.turmasLidas + 1, coleta.totalTurmas)} de ${coleta.totalTurmas}`
            : "Preparando"}{" "}
          · {coleta.etapa}
        </p>
      </div>
    </Cartao>
  );
}

export function Conectado() {
  const { sige, coleta, abrirPaginaSige, voltarPaginaSige, sair } = useSessao();
  const navegar = useNavigate();
  const [abrindo, setAbrindo] = useState<string | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [copiado, setCopiado] = useState(false);
  const [textoManual, setTextoManual] = useState<string | null>(null); // quando o navegador não deixa copiar
  const [endereco, setEndereco] = useState("");
  const [testando, setTestando] = useState(false);
  const [passos, setPassos] = useState<PassoTeste[]>([]);

  const mapas = useMemo(() => (sige ? sige.paginas.map(mapearPagina) : []), [sige]);
  // Terminou a leitura com esta tela aberta: vai direto para as turmas.
  const situacaoAnterior = useRef(coleta?.situacao);
  useEffect(() => {
    if (situacaoAnterior.current === "lendo" && coleta?.situacao === "pronta") navegar("/turmas");
    situacaoAnterior.current = coleta?.situacao;
  }, [coleta?.situacao, navegar]);
  if (!sige) return null;
  const lendo = coleta?.situacao === "lendo";
  const atual = mapas.at(-1);
  const paginaAtual = sige.paginas.at(-1);

  /** Abre a página (com os arquivos .js dela) e a acrescenta ao mapa. Devolve a página, ou null se não abriu. */
  async function abrir(caminho: string | null): Promise<PaginaSige | null> {
    if (!sige || !caminho || abrindo) return null;
    setErro(null);
    setAbrindo(caminho);
    try {
      const pagina = await sige.cliente.pedir({ metodo: "GET", caminho, referencia: paginaAtual?.url });
      verificarPagina(pagina);
      // Um .js pode citar a tela de login sem que a sessão tenha caído; sessão expirada redireciona para uma página.
      if (!ehScript(pagina.url) && pareceSessaoExpirada(pagina)) {
        sair("A sessão do SIGE expirou. Entre de novo para continuar.");
        navegar("/");
        return null;
      }
      // Os endereços das listas que se preenchem sozinhas costumam ficar nos arquivos .js da página.
      const scripts: ScriptSige[] = [];
      for (const caminhoScript of scriptsDaPagina(pagina)) {
        try {
          const js = await sige.cliente.pedir({ metodo: "GET", caminho: caminhoScript, referencia: pagina.url });
          if (js.status === 200 && ehScript(js.url) && !ehTelaLogin(js.html)) scripts.push({ url: js.url, codigo: js.html });
        } catch {
          // Um arquivo que não abre não impede o mapa da página.
        }
      }
      const completa = scripts.length ? { ...pagina, scripts } : pagina;
      abrirPaginaSige(completa);
      setCopiado(false);
      setTextoManual(null);
      return completa;
    } catch (e) {
      setErro(e instanceof ErroSige || e instanceof Error ? e.message : "Não foi possível abrir a página.");
      return null;
    } finally {
      setAbrindo(null);
    }
  }

  /** Abre o Mapa de Notas e percorre ofertas, períodos, a 1ª turma e as disciplinas dela. */
  async function testar() {
    if (!sige || testando || abrindo) return;
    setTestando(true);
    setPassos([]);
    try {
      const pagina = await abrir(CAMINHO_MAPA_NOTAS);
      if (!pagina) return;
      await testarLeitura(sige.cliente, pagina, setPassos);
    } catch (e) {
      if (e instanceof ErroSige && e.codigo === "sessao_expirada") {
        sair(e.message);
        navegar("/");
        return;
      }
      setErro(e instanceof Error ? e.message : "O teste da leitura falhou.");
    } finally {
      setTestando(false);
      setCopiado(false);
    }
  }

  function abrirEndereco(e: FormEvent) {
    e.preventDefault();
    let caminho: string;
    try {
      caminho = caminhoDigitado(endereco);
    } catch (falha) {
      setErro(falha instanceof Error ? falha.message : "Endereço inválido.");
      return;
    }
    void abrir(caminho);
  }

  async function copiar() {
    const texto = passos.length ? `${mapaComoTexto(mapas)}\n\n${testeComoTexto(passos)}` : mapaComoTexto(mapas);
    try {
      await navigator.clipboard.writeText(texto);
      setCopiado(true);
    } catch {
      setTextoManual(texto);
    }
  }

  const linkComAbrir = (l: LinkMapa, i: number) => (
    <li key={`${l.destino}-${i}`} className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-grade py-2 last:border-0">
      <span className="min-w-40 font-medium text-tinta">{l.texto}</span>
      <code className="flex-1 break-all text-xs text-tinta-2">{l.destino}</code>
      {l.caminho ? (
        <Botao tamanho="sm" variante="secundario" icone={ExternalLink} carregando={abrindo === l.caminho} onClick={() => void abrir(l.caminho)}>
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
            Usuário <strong className="text-tinta">{usuarioMascarado(sige.usuario)}</strong> · {ROTULO_REDE[sige.rede]} · desde{" "}
            {sige.conectadoEm.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}
          </>
        }
        acoes={<Etiqueta tom="bom"><PlugZap className="size-3.5" aria-hidden /> Sessão ativa nesta aba</Etiqueta>}
      />

      <LeituraDasNotas />

      <Cartao
        titulo="Diagnóstico da leitura"
        subtitulo="Se a leitura das notas falhar: refaz o caminho na tela Mapa de Notas (ofertas, períodos, 1ª turma e os relatórios dela) e descreve o que o SIGE respondeu. O resultado entra no mapa copiado, anonimizado, para enviar ao desenvolvedor."
        acoes={
          <Botao
            variante="secundario"
            icone={ScanSearch}
            carregando={testando}
            disabled={(abrindo !== null && !testando) || lendo}
            title={lendo ? "Espere a leitura das notas terminar" : undefined}
            onClick={() => void testar()}
          >
            {testando ? "Testando…" : passos.length ? "Testar de novo" : "Testar a leitura"}
          </Botao>
        }
      >
        {passos.length === 0 ? (
          <p className="text-sm text-tinta-2">{testando ? "Abrindo a tela Mapa de Notas…" : "Leva alguns segundos: o painel espera um pouco entre cada pedido ao SIGE."}</p>
        ) : (
          <ol className="flex flex-col gap-2 text-sm" aria-live="polite">
            {passos.map((p) => (
              <li key={p.titulo} className="flex items-start gap-2">
                {p.erro ? (
                  <CircleAlert className="mt-0.5 size-4 shrink-0 text-critico-texto" aria-label="Falhou" />
                ) : (
                  <Check className="mt-0.5 size-4 shrink-0 text-bom-texto" aria-label="Funcionou" />
                )}
                <div>
                  <p className="font-medium text-tinta">
                    {p.titulo}
                    <span className="font-normal text-tinta-2">
                      {p.erro ? ` · ${p.erro}` : p.opcoes.length ? ` · ${p.opcoes.length} ${p.opcoes.length === 1 ? "opção" : "opções"}` : " · ok"}
                    </span>
                  </p>
                  {p.opcoes.length > 0 && (
                    <p className="text-xs text-tinta-2">
                      {p.opcoes
                        .slice(0, 3)
                        .map((o) => textoSeguro(o.texto, 40) || mascarar(o.valor))
                        .join(" · ")}
                      {p.opcoes.length > 3 ? " · …" : ""}
                    </p>
                  )}
                  {p.detalhes[0] && <p className="text-xs text-tinta-2">{p.detalhes[0]}</p>}
                </div>
              </li>
            ))}
            {!testando && <li className="text-xs text-tinta-2">Pronto. Agora clique em “Copiar mapa” logo abaixo e envie o texto.</li>}
          </ol>
        )}
      </Cartao>

      <Cartao
        titulo="Mapa das páginas do SIGE"
        subtitulo="A estrutura das páginas (links, formulários, tabelas) sem os dados: números longos, datas, CPF, e-mails e textos que parecem nomes são ocultados."
        acoes={
          <Botao variante="secundario" icone={copiado ? Check : ClipboardCopy} onClick={() => void copiar()}>
            {copiado ? "Copiado" : `Copiar mapa (${mapas.length} ${mapas.length === 1 ? "página" : "páginas"})`}
          </Botao>
        }
      >
        {textoManual !== null && (
          <div className="mb-4">
            <label htmlFor="mapa-manual" className="mb-1 block text-sm text-tinta-2">
              O navegador não deixou copiar sozinho. Clique no texto abaixo, aperte <kbd>Ctrl</kbd>+<kbd>A</kbd> e depois{" "}
              <kbd>Ctrl</kbd>+<kbd>C</kbd>.
            </label>
            <textarea
              id="mapa-manual"
              readOnly
              rows={10}
              value={textoManual}
              onFocus={(e) => e.currentTarget.select()}
              className="w-full rounded-lg border border-grade bg-white p-2 font-mono text-xs text-tinta"
            />
          </div>
        )}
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
        <form onSubmit={abrirEndereco} className="mb-4 flex flex-wrap items-end gap-2">
          <Campo
            rotulo="Abrir uma página pelo endereço"
            dica="Cole o endereço de uma página de consulta do SIGE, como https://sige.seduc.ce.gov.br/Academico/Relatorios/Aluno/MaterialEscrituracao.asp"
            className="min-w-72 flex-1"
          >
            {(p) => (
              <CampoTexto
                {...p}
                value={endereco}
                onChange={(e) => setEndereco(e.target.value)}
                placeholder="https://sige.seduc.ce.gov.br/Academico/…"
                maxLength={500}
                autoComplete="off"
                spellCheck={false}
              />
            )}
          </Campo>
          <Botao type="submit" variante="secundario" icone={ExternalLink} carregando={abrindo !== null}>
            Abrir
          </Botao>
        </form>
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
            {atual.listas.length > 0 && (
              <section aria-label="Listas de escolha">
                <h3 className="mb-1 text-sm font-semibold text-tinta">Listas de escolha</h3>
                <ul className="flex flex-col gap-2 text-sm">
                  {atual.listas.map((l, i) => (
                    <li key={i} className="rounded-lg border border-grade p-3">
                      <p className="font-medium">
                        {l.nome} <span className="text-tinta-2">· {l.opcoes} {l.opcoes === 1 ? "opção" : "opções"}</span>
                      </p>
                      {l.aoMudar && <p className="mt-1 break-all text-xs text-tinta-2">Ao mudar: <code>{l.aoMudar}</code></p>}
                      {l.exemplos.length > 0 && <p className="mt-1 text-xs text-tinta-2">{l.exemplos.join(" · ")}</p>}
                    </li>
                  ))}
                </ul>
              </section>
            )}
            {atual.botoes.length > 0 && (
              <section aria-label="Botões">
                <h3 className="mb-1 text-sm font-semibold text-tinta">Botões</h3>
                <ul className="text-sm">
                  {atual.botoes.map((b, i) => (
                    <li key={i} className="flex flex-wrap gap-x-3 border-b border-grade py-1.5 last:border-0">
                      <span className="min-w-40 font-medium">{b.texto}</span>
                      <code className="flex-1 break-all text-xs text-tinta-2">{b.acao}</code>
                    </li>
                  ))}
                </ul>
              </section>
            )}
            {(atual.scripts.externos.length > 0 || atual.scripts.funcoes.length > 0 || atual.scripts.ajax) && (
              <section aria-label="Scripts">
                <h3 className="mb-1 text-sm font-semibold text-tinta">Scripts{atual.scripts.ajax ? " (usa AJAX)" : ""}</h3>
                <ul className="list-disc pl-5 text-xs text-tinta-2">
                  {atual.scripts.externos.map((s) => (
                    <li key={s}>arquivo <code>{s}</code></li>
                  ))}
                  {atual.scripts.lidos > 0 && (
                    <li>
                      {atual.scripts.lidos === 1 ? "1 arquivo lido" : `${atual.scripts.lidos} arquivos lidos`}: os endereços que eles usam estão em Links
                    </li>
                  )}
                  {atual.scripts.funcoes.length > 0 && <li>funções: {atual.scripts.funcoes.join(", ")}</li>}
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
            {atual.codigo.length > 0 && (
              <section aria-label="Código das funções">
                <details>
                  <summary className="cursor-pointer text-sm font-semibold text-tinta">
                    Código das funções ({atual.codigo.length}), sem comentários e anonimizado
                  </summary>
                  <div className="mt-2 flex flex-col gap-2">
                    {atual.codigo.map((c) => (
                      <div key={c.nome}>
                        <p className="text-xs font-medium text-tinta">{c.nome}</p>
                        <pre className="max-h-48 overflow-auto whitespace-pre-wrap break-all rounded bg-plano p-2 text-[11px] leading-snug text-tinta-2">{c.codigo}</pre>
                      </div>
                    ))}
                  </div>
                </details>
              </section>
            )}
          </div>
        )}
      </Cartao>
    </div>
  );
}
