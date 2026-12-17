import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  CircleHelp,
  Loader2,
  OctagonAlert,
  RefreshCw,
  X,
  type LucideIcon,
} from "lucide-react";
import {
  useEffect,
  useId,
  useRef,
  useState,
  type ButtonHTMLAttributes,
  type InputHTMLAttributes,
  type KeyboardEvent as EventoTecla,
  type ReactNode,
  type Ref,
  type SelectHTMLAttributes,
  type TextareaHTMLAttributes,
} from "react";
import { Link, type LinkProps } from "react-router";

import type { Semaforo } from "../analise/motor";
import { ROTULO_GRUPO, TOM_GRUPO, type Grupo } from "../analise/turma";
import { STATUS } from "../lib/cores";
import { ROTULO_SEMAFORO } from "../lib/formato";

export function cx(...classes: (string | false | null | undefined)[]): string {
  return classes.filter(Boolean).join(" ");
}

// ------------------------------------------------------------------ botões
type Variante = "primario" | "secundario" | "perigo" | "fantasma";

const VARIANTES: Record<Variante, string> = {
  primario: "bg-marca-600 text-white hover:bg-marca-700 disabled:bg-marca-600/50",
  secundario: "border border-borda bg-white text-tinta hover:bg-plano disabled:text-tinta-2/60",
  perigo: "bg-critico text-white hover:bg-critico-texto disabled:bg-critico/50",
  fantasma: "text-tinta-2 hover:bg-black/5 hover:text-tinta disabled:text-tinta-2/50",
};

interface BotaoProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  ref?: Ref<HTMLButtonElement>;
  variante?: Variante;
  tamanho?: "sm" | "md";
  icone?: LucideIcon;
  carregando?: boolean;
}

function classeBotao(variante: Variante, tamanho: "sm" | "md", className?: string): string {
  return cx(
    "inline-flex items-center justify-center gap-2 rounded-lg font-medium transition-colors disabled:cursor-not-allowed",
    tamanho === "sm" ? "h-8 px-2.5 text-sm" : "h-10 px-4 text-sm",
    VARIANTES[variante],
    className,
  );
}

/** Navegação com aparência de botão: um único <a>, sem <button> aninhado (HTML válido, uma parada de Tab). */
export function LinkBotao({
  variante = "secundario",
  tamanho = "md",
  icone: Icone,
  className,
  children,
  ...resto
}: LinkProps & { variante?: Variante; tamanho?: "sm" | "md"; icone?: LucideIcon }) {
  return (
    <Link className={classeBotao(variante, tamanho, className)} {...resto}>
      {Icone && <Icone className="size-4" aria-hidden />}
      {children}
    </Link>
  );
}

export function Botao({
  variante = "secundario",
  tamanho = "md",
  icone: Icone,
  carregando = false,
  className,
  children,
  disabled,
  type = "button",
  onClick,
  ...resto
}: BotaoProps) {
  // Carregando: aria-disabled em vez de disabled, para o botão não perder o foco do teclado
  // (um botão desabilitado com foco devolve o foco ao <body>). Cliques e envios são ignorados.
  return (
    <button
      type={type}
      disabled={disabled}
      aria-disabled={carregando || undefined}
      aria-busy={carregando || undefined}
      onClick={(e) => {
        if (carregando) {
          e.preventDefault();
          return;
        }
        onClick?.(e);
      }}
      className={classeBotao(variante, tamanho, cx(carregando && "cursor-progress", className))}
      {...resto}
    >
      {carregando ? (
        <Loader2 className="size-4 animate-spin" aria-hidden />
      ) : (
        Icone && <Icone className="size-4" aria-hidden />
      )}
      {children}
    </button>
  );
}

// ------------------------------------------------------------------ menu
export interface ItemMenu {
  rotulo: string;
  icone?: LucideIcon;
  aoEscolher: () => void;
}

/** Botão que abre uma lista curta de ações (setas, Home/End e Esc pelo teclado). */
export function Menu({ rotulo, icone, itens }: { rotulo: string; icone?: LucideIcon; itens: ItemMenu[] }) {
  const [aberto, setAberto] = useState(false);
  const raiz = useRef<HTMLDivElement>(null);
  const botao = useRef<HTMLButtonElement>(null);
  const listaId = useId();

  useEffect(() => {
    if (!aberto) return;
    raiz.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus();
    const fora = (e: PointerEvent) => {
      if (!raiz.current?.contains(e.target as Node)) setAberto(false);
    };
    const tecla = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setAberto(false);
      botao.current?.focus();
    };
    document.addEventListener("pointerdown", fora);
    document.addEventListener("keydown", tecla);
    return () => {
      document.removeEventListener("pointerdown", fora);
      document.removeEventListener("keydown", tecla);
    };
  }, [aberto]);

  function mover(e: EventoTecla<HTMLDivElement>) {
    if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(e.key)) return;
    e.preventDefault();
    const opcoes = [...(raiz.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [])];
    const atual = opcoes.indexOf(document.activeElement as HTMLElement);
    const n = opcoes.length;
    const proximo = e.key === "Home" ? 0 : e.key === "End" ? n - 1 : (atual + (e.key === "ArrowDown" ? 1 : -1) + n) % n;
    opcoes[proximo]?.focus();
  }

  return (
    <div
      ref={raiz}
      className="relative"
      onBlur={(e) => {
        if (!raiz.current?.contains(e.relatedTarget as Node | null)) setAberto(false);
      }}
    >
      <Botao
        ref={botao}
        variante="fantasma"
        icone={icone}
        aria-haspopup="menu"
        aria-expanded={aberto}
        aria-controls={aberto ? listaId : undefined}
        onClick={() => setAberto((a) => !a)}
      >
        {rotulo}
        <ChevronDown className={cx("size-4 transition-transform", aberto && "rotate-180")} aria-hidden />
      </Botao>
      {aberto && (
        <div
          id={listaId}
          role="menu"
          aria-label={rotulo}
          onKeyDown={mover}
          className="absolute right-0 z-40 mt-1 min-w-56 rounded-lg border border-borda bg-white p-1 text-tinta shadow-lg"
        >
          {itens.map(({ rotulo: texto, icone: Icone, aoEscolher }) => (
            <button
              key={texto}
              type="button"
              role="menuitem"
              tabIndex={-1}
              onClick={() => {
                setAberto(false);
                aoEscolher();
              }}
              className="flex w-full items-center gap-2 rounded-md px-3 py-2 text-left text-sm hover:bg-plano focus:bg-plano focus:outline-none"
            >
              {Icone && <Icone className="size-4 text-tinta-2" aria-hidden />}
              {texto}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

// ------------------------------------------------------------------ superfícies
export function Cartao({
  titulo,
  subtitulo,
  acoes,
  children,
  className,
  semPadding = false,
}: {
  titulo?: ReactNode;
  subtitulo?: ReactNode;
  acoes?: ReactNode;
  children: ReactNode;
  className?: string;
  semPadding?: boolean;
}) {
  return (
    <section className={cx("rounded-xl border border-borda bg-superficie shadow-xs", className)}>
      {(titulo || acoes) && (
        <header className="flex flex-wrap items-start justify-between gap-3 border-b border-grade px-5 py-3.5">
          <div>
            {titulo && <h2 className="text-[15px] font-semibold text-tinta">{titulo}</h2>}
            {subtitulo && <p className="mt-0.5 text-sm text-tinta-2">{subtitulo}</p>}
          </div>
          {acoes && <div className="flex flex-wrap items-center gap-2">{acoes}</div>}
        </header>
      )}
      <div className={semPadding ? "" : "p-5"}>{children}</div>
    </section>
  );
}

export function Carregando({ texto = "Carregando…", className }: { texto?: string; className?: string }) {
  return (
    <div role="status" className={cx("flex items-center justify-center gap-2 py-10 text-sm text-tinta-2", className)}>
      <Loader2 className="size-5 animate-spin" aria-hidden />
      {texto}
    </div>
  );
}

/** Mensagem amigável para qualquer erro (os erros do painel já trazem texto em português). */
export function mensagemDeErro(erro: unknown): string {
  if (erro instanceof Error && erro.message) return erro.message;
  if (typeof erro === "string" && erro) return erro;
  return "Algo deu errado. Tente de novo.";
}

export function CaixaErro({
  erro,
  aoTentar,
  className,
}: {
  erro: unknown;
  aoTentar?: () => void;
  className?: string;
}) {
  return (
    <div
      role="alert"
      className={cx(
        "flex items-start gap-3 rounded-lg border border-critico/30 bg-critico-fundo px-4 py-3 text-sm text-critico-texto",
        className,
      )}
    >
      <OctagonAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
      <p className="flex-1">{mensagemDeErro(erro)}</p>
      {aoTentar && (
        <button type="button" onClick={aoTentar} className="inline-flex items-center gap-1 font-medium underline">
          <RefreshCw className="size-3.5" aria-hidden /> Tentar de novo
        </button>
      )}
    </div>
  );
}

export function Aviso({ children, tom = "info", className }: { children: ReactNode; tom?: "info" | "alerta"; className?: string }) {
  return (
    <div
      className={cx(
        "flex items-start gap-2.5 rounded-lg border px-4 py-3 text-sm",
        tom === "alerta"
          ? "border-alerta/50 bg-alerta-fundo text-alerta-texto"
          : "border-marca-100 bg-marca-50 text-marca-800",
        className,
      )}
    >
      {tom === "alerta" ? (
        <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
      ) : (
        <CircleHelp className="mt-0.5 size-4 shrink-0" aria-hidden />
      )}
      <div className="flex-1">{children}</div>
    </div>
  );
}

export function Vazio({
  icone: Icone = CircleHelp,
  titulo,
  children,
  acao,
}: {
  icone?: LucideIcon;
  titulo: string;
  children?: ReactNode;
  acao?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center px-6 py-12 text-center">
      <Icone className="size-10 text-eixo" aria-hidden />
      <h3 className="mt-3 font-semibold text-tinta">{titulo}</h3>
      {children && <div className="mt-1 max-w-md text-sm text-tinta-2">{children}</div>}
      {acao && <div className="mt-4">{acao}</div>}
    </div>
  );
}

// ------------------------------------------------------------------ formulários
export function Campo({
  rotulo,
  erro,
  dica,
  children,
  className,
  id,
}: {
  rotulo: ReactNode;
  erro?: string | undefined;
  dica?: ReactNode;
  children: (props: { id: string; "aria-invalid": boolean; "aria-describedby"?: string }) => ReactNode;
  className?: string;
  id?: string;
}) {
  const gerado = useId();
  const campoId = id ?? gerado;
  const descricao = erro || dica ? `${campoId}-desc` : undefined;
  return (
    <div className={cx("flex flex-col gap-1.5", className)}>
      <label htmlFor={campoId} className="text-sm font-medium text-tinta">
        {rotulo}
      </label>
      {children({ id: campoId, "aria-invalid": Boolean(erro), "aria-describedby": descricao })}
      {erro ? (
        <p id={descricao} className="text-xs text-critico-texto">
          {erro}
        </p>
      ) : (
        dica && (
          <p id={descricao} className="text-xs text-tinta-2">
            {dica}
          </p>
        )
      )}
    </div>
  );
}

const CLASSE_ENTRADA =
  "rounded-lg border border-borda bg-white px-3 text-sm text-tinta placeholder:text-tinta-2/60 focus:border-marca-500 focus:outline-none focus:ring-2 focus:ring-marca-500/20 disabled:bg-plano aria-[invalid=true]:border-critico";

/** Largura e altura padrão só quando o chamador não define as suas: sem tailwind-merge,
 * "w-full" e "w-44" juntos seriam decididos pela ordem do CSS gerado, não pela intenção. */
function classeEntrada(className = "", alturaPadrao = "h-10", prefixoAltura = "h-"): string {
  return cx(
    CLASSE_ENTRADA,
    !/(^|\s)w-/.test(className) && "w-full",
    !new RegExp(`(^|\\s)${prefixoAltura}`).test(className) && alturaPadrao,
    className,
  );
}

export function Entrada({ className, ...props }: InputHTMLAttributes<HTMLInputElement> & { ref?: Ref<HTMLInputElement> }) {
  return <input className={classeEntrada(className)} {...props} />;
}

export function Selecao({ className, children, ...props }: SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select className={cx(classeEntrada(className), "pr-8")} {...props}>
      {children}
    </select>
  );
}

export function AreaTexto({ className, ...props }: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea className={cx(classeEntrada(className, "min-h-20", "min-h-"), "py-2")} {...props} />;
}

// ------------------------------------------------------------------ modal
export function Modal({
  titulo,
  aoFechar,
  children,
  rodape,
  largura = "max-w-lg",
  fecharDesabilitado = false,
}: {
  titulo: ReactNode;
  aoFechar: () => void;
  children: ReactNode;
  rodape?: ReactNode;
  largura?: string;
  fecharDesabilitado?: boolean;
}) {
  const painel = useRef<HTMLDivElement>(null);
  const tituloId = useId();
  useEffect(() => {
    const anterior = document.activeElement as HTMLElement | null;
    const foco = painel.current?.querySelector<HTMLElement>(
      "input:not([type=hidden]):not([disabled]), select, textarea, button[data-autofoco]",
    );
    (foco ?? painel.current)?.focus();
    const tecla = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !fecharDesabilitado) aoFechar();
    };
    document.addEventListener("keydown", tecla);
    return () => {
      document.removeEventListener("keydown", tecla);
      anterior?.focus?.();
    };
  }, [aoFechar, fecharDesabilitado]);

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/40 p-4 sm:items-center">
      <div
        ref={painel}
        role="dialog"
        aria-modal="true"
        aria-labelledby={tituloId}
        tabIndex={-1}
        className={cx("w-full rounded-xl bg-white text-tinta shadow-2xl [color-scheme:light]", largura)}
      >
        <header className="flex items-center justify-between gap-4 border-b border-grade px-5 py-4">
          <h2 id={tituloId} className="text-base font-semibold">
            {titulo}
          </h2>
          <button
            type="button"
            onClick={aoFechar}
            disabled={fecharDesabilitado}
            className="rounded-md p-1 text-tinta-2 hover:bg-black/5 disabled:opacity-40"
            aria-label="Fechar"
          >
            <X className="size-5" aria-hidden />
          </button>
        </header>
        <div className="px-5 py-4">{children}</div>
        {rodape && <footer className="flex flex-wrap justify-end gap-2 border-t border-grade px-5 py-3">{rodape}</footer>}
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ semáforo e etiquetas
const ICONE_SEMAFORO: Record<Semaforo, LucideIcon> = {
  vermelho: OctagonAlert,
  amarelo: AlertTriangle,
  verde: CheckCircle2,
  sem_dados: CircleHelp,
};

/** Status nunca só por cor: ícone + rótulo (ou rótulo acessível na versão compacta). */
export function BadgeSemaforo({
  semaforo,
  compacto = false,
  rotulo,
  className,
}: {
  semaforo: Semaforo;
  compacto?: boolean;
  rotulo?: string;
  className?: string;
}) {
  const Icone = ICONE_SEMAFORO[semaforo];
  const s = STATUS[semaforo];
  const texto = rotulo ?? ROTULO_SEMAFORO[semaforo];
  if (compacto) {
    return (
      <span title={texto} className={cx("inline-flex", className)} style={{ color: s.cor }}>
        <Icone className="size-4" aria-hidden />
        <span className="sr-only">{texto}</span>
      </span>
    );
  }
  return (
    <span
      className={cx("inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-semibold", className)}
      style={{ backgroundColor: s.fundo, color: s.texto }}
    >
      <Icone className="size-3.5" style={{ color: s.cor }} aria-hidden />
      {texto}
    </span>
  );
}

export function IconeSemaforo({ semaforo, className }: { semaforo: Semaforo; className?: string }) {
  const Icone = ICONE_SEMAFORO[semaforo];
  return <Icone className={className} style={{ color: STATUS[semaforo].cor }} aria-hidden />;
}

export function Etiqueta({
  children,
  tom = "neutro",
  className,
}: {
  children: ReactNode;
  tom?: "neutro" | "marca" | "bom" | "alerta" | "critico";
  className?: string;
}) {
  const tons = {
    neutro: "bg-neutro-fundo text-tinta-2",
    marca: "bg-marca-50 text-marca-700",
    bom: "bg-bom-fundo text-bom-texto",
    alerta: "bg-alerta-fundo text-alerta-texto",
    critico: "bg-critico-fundo text-critico-texto",
  };
  return (
    <span className={cx("inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium", tons[tom], className)}>
      {children}
    </span>
  );
}

// ------------------------------------------------------------------ indicadores
export function Indicador({
  rotulo,
  valor,
  detalhe,
  icone: Icone,
  tom,
}: {
  rotulo: string;
  valor: ReactNode;
  detalhe?: ReactNode;
  icone?: LucideIcon;
  tom?: Semaforo;
}) {
  return (
    <div className="rounded-xl border border-borda bg-superficie px-4 py-3.5 shadow-xs">
      <div className="flex items-center gap-1.5 text-sm text-tinta-2">
        {Icone && <Icone className="size-4" aria-hidden style={tom ? { color: STATUS[tom].cor } : undefined} />}
        {rotulo}
      </div>
      <div className="mt-1 text-2xl font-semibold text-tinta">{valor}</div>
      {detalhe && <div className="mt-0.5 text-xs text-tinta-2">{detalhe}</div>}
    </div>
  );
}

export function BarraProgresso({ valor, rotulo }: { valor: number; rotulo: string }) {
  const v = Math.max(0, Math.min(100, valor));
  return (
    <div
      role="progressbar"
      aria-label={rotulo}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(v)}
      className="h-2.5 w-full overflow-hidden rounded-full bg-grade"
    >
      <div className="h-full rounded-full bg-marca-500 transition-[width] duration-500" style={{ width: `${v}%` }} />
    </div>
  );
}

export function Abas<T extends string>({
  abas,
  atual,
  aoMudar,
}: {
  abas: { valor: T; rotulo: string; contagem?: number }[];
  atual: T;
  aoMudar: (valor: T) => void;
}) {
  return (
    <div role="tablist" className="relative flex gap-1 overflow-x-auto overflow-y-hidden shadow-[inset_0_-1px_0_var(--color-grade)]">
      {abas.map((aba) => (
        <button
          key={aba.valor}
          role="tab"
          type="button"
          aria-selected={aba.valor === atual}
          onClick={() => aoMudar(aba.valor)}
          className={cx(
            "whitespace-nowrap border-b-2 px-3 py-2 text-sm font-medium transition-colors",
            aba.valor === atual ? "border-marca-600 text-marca-700" : "border-transparent text-tinta-2 hover:text-tinta",
          )}
        >
          {aba.rotulo}
          {aba.contagem !== undefined && (
            <span className="ml-1.5 rounded-full bg-neutro-fundo px-1.5 py-px text-xs text-tinta-2">{aba.contagem}</span>
          )}
        </button>
      ))}
    </div>
  );
}

export function CabecalhoPagina({
  titulo,
  subtitulo,
  acoes,
  voltar,
}: {
  titulo: ReactNode;
  subtitulo?: ReactNode;
  acoes?: ReactNode;
  voltar?: ReactNode;
}) {
  return (
    <div className="mb-5 flex flex-wrap items-end justify-between gap-4">
      <div className="min-w-0">
        {voltar && <div className="mb-1 text-sm">{voltar}</div>}
        <h1 className="text-2xl font-semibold tracking-tight text-tinta">{titulo}</h1>
        {subtitulo && <div className="mt-1 text-sm text-tinta-2">{subtitulo}</div>}
      </div>
      {acoes && <div className="flex flex-wrap items-center gap-2">{acoes}</div>}
    </div>
  );
}

/** Grupo pedagógico com o ícone e as cores do semáforo correspondente (nunca só a cor). */
export function BadgeGrupo({ grupo, className }: { grupo: Grupo | null; className?: string }) {
  if (!grupo) return <BadgeSemaforo semaforo="sem_dados" className={className} />;
  return <BadgeSemaforo semaforo={TOM_GRUPO[grupo]} rotulo={ROTULO_GRUPO[grupo]} className={className} />;
}
