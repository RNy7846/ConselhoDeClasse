import { CheckCircle2, ChevronDown, FileUp, Loader2, LockKeyhole, PlayCircle, ShieldCheck } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { useNavigate } from "react-router";

import { Aviso, Botao, CaixaErro, Campo, Entrada as CampoTexto, cx } from "../componentes/ui";
import { URL_INTERMEDIARIO } from "../config";
import { useSessao } from "../estado/Sessao";
import { lerArquivo } from "../lib/arquivo";
import { ClienteSige, ErroSige } from "../sige/cliente";
import { ROTULO_ETAPA, ROTULO_REDE, entrarNoSige, esperaAposFalhas, type EtapaLogin, type Rede } from "../sige/login";

const ETAPAS: EtapaLogin[] = ["abrindo", "tela_login", "entrando"];

/** 75000 → "1:15" */
function formatarEspera(ms: number): string {
  const s = Math.ceil(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

export function Entrada() {
  const { dados, sige, conectar, abrirExemplo, abrirDados, avisoSaida, limparAviso } = useSessao();
  const navegar = useNavigate();
  const [rede, setRede] = useState<Rede>("estado");
  const [usuario, setUsuario] = useState("");
  const [etapa, setEtapa] = useState<EtapaLogin | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [erroArquivo, setErroArquivo] = useState<string | null>(null);
  const senha = useRef<HTMLInputElement>(null);
  const caixaErro = useRef<HTMLDivElement>(null);
  const cancelar = useRef<AbortController | null>(null);
  // Senhas erradas seguidas e pausa obrigatória (só na memória desta aba).
  const [falhas, setFalhas] = useState(0);
  const [liberaEm, setLiberaEm] = useState<number | null>(null);
  const [agora, setAgora] = useState(() => Date.now());
  const configurado = URL_INTERMEDIARIO !== "";
  const espera = liberaEm !== null ? Math.max(0, liberaEm - agora) : 0;
  const pausado = espera > 0;

  useEffect(() => () => cancelar.current?.abort(), []);
  useEffect(() => {
    if (liberaEm === null) return;
    const relogio = window.setInterval(() => {
      const t = Date.now();
      setAgora(t);
      if (t >= liberaEm) setLiberaEm(null);
    }, 1000);
    return () => window.clearInterval(relogio);
  }, [liberaEm]);
  useEffect(() => {
    if (erro) caixaErro.current?.focus();
  }, [erro]);

  async function entrar(e: FormEvent) {
    e.preventDefault();
    if (etapa || pausado) return;
    // A senha sai do campo na hora: só existe dentro do objeto abaixo até o fim do login.
    const credenciais = { usuario, senha: senha.current?.value ?? "", rede };
    if (senha.current) senha.current.value = "";
    let enviouSenha = false;
    setErro(null);
    limparAviso();
    const controle = new AbortController();
    cancelar.current = controle;
    try {
      const cliente = new ClienteSige(URL_INTERMEDIARIO, { sinal: controle.signal });
      setEtapa("abrindo");
      const pagina = await entrarNoSige(cliente, credenciais, (etapaAtual) => {
        if (etapaAtual === "entrando") enviouSenha = true;
        setEtapa(etapaAtual);
      });
      setFalhas(0);
      conectar({ cliente, usuario: credenciais.usuario.trim(), rede, conectadoEm: new Date(), paginas: [pagina] });
      navegar("/turmas");
    } catch (err) {
      credenciais.senha = "";
      if (err instanceof ErroSige && err.codigo === "credenciais" && enviouSenha) {
        const total = falhas + 1;
        setFalhas(total);
        const pausa = esperaAposFalhas(total);
        if (pausa > 0) {
          setAgora(Date.now());
          setLiberaEm(Date.now() + pausa);
        }
      } else if (err instanceof ErroSige && err.codigo === "limite") {
        setAgora(Date.now());
        setLiberaEm(Date.now() + 60_000);
      }
      if (!controle.signal.aborted) setErro(err instanceof Error ? err.message : "Não foi possível entrar no SIGE.");
    } finally {
      cancelar.current = null;
      setEtapa(null);
    }
  }

  function verExemplo() {
    abrirExemplo();
    navegar("/turmas");
  }

  async function abrir(arquivo: File | undefined) {
    if (!arquivo) return;
    setErroArquivo(null);
    try {
      abrirDados(await lerArquivo(arquivo));
      navegar("/turmas");
    } catch (err) {
      setErroArquivo(err instanceof Error ? err.message : "Não foi possível abrir o arquivo.");
    }
  }

  const bloqueado = !configurado || etapa !== null || pausado;

  return (
    <div className="mx-auto flex w-full max-w-md flex-col gap-5 sm:py-6">
      <div className="text-center">
        <h1 className="text-2xl font-semibold tracking-tight text-tinta">Painel Pedagógico</h1>
        <p className="mt-1 text-sm text-tinta-2">O retrato de cada turma e de cada estudante, a partir das notas do SIGE Escola.</p>
      </div>

      {avisoSaida && <Aviso>{avisoSaida}</Aviso>}
      {(dados || sige) && (
        <Aviso>
          Você já tem uma sessão aberta nesta aba.{" "}
          <button type="button" className="font-medium underline" onClick={() => navegar("/turmas")}>
            Continuar
          </button>
        </Aviso>
      )}

      <section aria-labelledby="titulo-login" className="rounded-xl border border-borda bg-superficie p-6 shadow-xs">
        <h2 id="titulo-login" className="text-base font-semibold text-tinta">
          Entrar com a conta do SIGE
        </h2>
        <p className="mt-0.5 text-sm text-tinta-2">O mesmo usuário e senha do módulo Acadêmico.</p>
        {!configurado && (
          <Aviso className="mt-4">
            O intermediário ainda não foi configurado nesta publicação, então o login real está desativado. Veja o guia de publicação ou use o
            exemplo abaixo.
          </Aviso>
        )}
        <form onSubmit={entrar} className="mt-5 flex flex-col gap-4" autoComplete="off">
          <fieldset disabled={bloqueado}>
            <legend className="mb-1.5 text-sm font-medium text-tinta">Rede</legend>
            <div className="grid grid-cols-2 gap-1 rounded-lg bg-plano p-1">
              {(Object.keys(ROTULO_REDE) as Rede[]).map((r) => (
                <label
                  key={r}
                  className={cx(
                    "flex h-9 cursor-pointer items-center justify-center rounded-md text-sm font-medium transition-colors has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-marca-500 has-[:disabled]:cursor-not-allowed",
                    rede === r ? "bg-white text-tinta shadow-xs" : "text-tinta-2 hover:text-tinta",
                  )}
                >
                  <input type="radio" name="rede" value={r} checked={rede === r} onChange={() => setRede(r)} className="sr-only" />
                  {ROTULO_REDE[r]}
                </label>
              ))}
            </div>
          </fieldset>
          <Campo rotulo="Usuário">
            {(p) => (
              <CampoTexto
                {...p}
                value={usuario}
                onChange={(e) => setUsuario(e.target.value)}
                maxLength={20}
                autoComplete="username"
                autoCapitalize="none"
                spellCheck={false}
                disabled={bloqueado}
                required
              />
            )}
          </Campo>
          <Campo rotulo="Senha">
            {(p) => (
              <CampoTexto {...p} ref={senha} type="password" maxLength={15} autoComplete="current-password" disabled={bloqueado} required />
            )}
          </Campo>
          {pausado && (
            <Aviso tom="alerta">
              Por segurança, espere <strong className="tabular">{formatarEspera(espera)}</strong> para tentar de novo. Várias tentativas erradas
              seguidas podem bloquear a sua conta no SIGE.
            </Aviso>
          )}
          <Botao type="submit" variante="primario" icone={LockKeyhole} carregando={etapa !== null} disabled={!configurado || pausado} className="w-full">
            Entrar
          </Botao>
          {etapa && (
            <Botao variante="fantasma" onClick={() => cancelar.current?.abort()}>
              Cancelar
            </Botao>
          )}
        </form>

        {etapa && (
          <ol className="mt-4 flex flex-col gap-1.5 text-sm" aria-live="polite" aria-label="Progresso do login">
            {ETAPAS.map((e, i) => {
              const atual = ETAPAS.indexOf(etapa);
              return (
                <li key={e} className={cx("flex items-center gap-2", i > atual && "text-tinta-2/60")}>
                  {i < atual ? (
                    <CheckCircle2 className="size-4 text-bom" aria-hidden />
                  ) : i === atual ? (
                    <Loader2 className="size-4 animate-spin text-marca-600" aria-hidden />
                  ) : (
                    <span className="size-4 rounded-full border border-borda" aria-hidden />
                  )}
                  {ROTULO_ETAPA[e]}
                </li>
              );
            })}
          </ol>
        )}
        {erro && (
          <div ref={caixaErro} tabIndex={-1} className="mt-4 outline-none">
            <CaixaErro erro={erro} />
          </div>
        )}

        <p className="mt-5 flex items-start gap-2 border-t border-grade pt-4 text-xs text-tinta-2">
          <ShieldCheck className="size-4 shrink-0 text-bom" aria-hidden />
          <span>
            Este site <strong className="text-tinta">não é o SIGE oficial</strong>. A senha serve só para entrar no SIGE e não fica guardada em
            lugar nenhum.
          </span>
        </p>
      </section>

      <div className="flex items-center gap-3 text-xs text-tinta-2" aria-hidden>
        <span className="h-px flex-1 bg-borda" /> ou <span className="h-px flex-1 bg-borda" />
      </div>

      <div className="grid gap-2 sm:grid-cols-2">
        <Botao variante="secundario" icone={PlayCircle} onClick={verExemplo}>
          Ver um exemplo
        </Botao>
        <label className="inline-flex h-10 cursor-pointer items-center justify-center gap-2 rounded-lg border border-borda bg-white px-4 text-sm font-medium text-tinta focus-within:outline-2 focus-within:outline-marca-500 hover:bg-plano">
          <FileUp className="size-4" aria-hidden />
          Abrir arquivo .json
          <input
            type="file"
            accept="application/json,.json"
            className="sr-only"
            onChange={(e) => {
              void abrir(e.target.files?.[0]);
              e.target.value = "";
            }}
          />
        </label>
      </div>
      {erroArquivo && <CaixaErro erro={erroArquivo} />}

      <details className="group rounded-xl border border-borda bg-superficie px-5 py-3 text-sm text-tinta-2">
        <summary className="flex cursor-pointer list-none items-center gap-2 font-medium text-tinta [&::-webkit-details-marker]:hidden">
          <ShieldCheck className="size-4 text-bom" aria-hidden />
          Como os seus dados e os dos estudantes ficam protegidos
          <ChevronDown className="ml-auto size-4 text-tinta-2 transition-transform group-open:rotate-180" aria-hidden />
        </summary>
        <ul className="mt-3 list-disc space-y-1 pl-5">
          <li>A senha é usada só para entrar no SIGE e descartada em seguida.</li>
          <li>Nada é gravado: os dados ficam na memória desta aba e somem ao sair, recarregar ou fechar.</li>
          <li>Sem uso por 30 minutos, o painel sai sozinho.</li>
          <li>Em computador compartilhado, recuse se o navegador oferecer para salvar a senha.</li>
          <li>O arquivo .json do menu “Mais” tem dados pessoais de estudantes: guarde-o com cuidado e nunca o publique.</li>
        </ul>
      </details>
    </div>
  );
}
