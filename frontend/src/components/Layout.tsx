import {
  ClipboardList,
  KeyRound,
  LayoutDashboard,
  Loader2,
  LogOut,
  Menu,
  Presentation,
  RefreshCw,
  School,
  ScrollText,
  Settings,
  UserCog,
  X,
  type LucideIcon,
} from "lucide-react";
import { useEffect, useState } from "react";
import { Link, NavLink, Outlet, useLocation } from "react-router";

import { useAplicacao } from "../app/Contexto";
import { useSessao, useUsuario } from "../auth/Sessao";
import { ROTULO_PERFIL } from "../lib/formato";
import { SyncModal } from "./SyncModal";
import { Botao, LinkBotao, Selecao, cx } from "./ui";

function ItemMenu({ para, icone: Icone, children, fim = false }: { para: string; icone: LucideIcon; children: string; fim?: boolean }) {
  return (
    <NavLink
      to={para}
      end={fim}
      className={({ isActive }) =>
        cx(
          "flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium transition-colors",
          isActive ? "bg-marca-50 text-marca-700" : "text-tinta-2 hover:bg-black/5 hover:text-tinta",
        )
      }
    >
      <Icone className="size-4 shrink-0" aria-hidden />
      <span className="truncate">{children}</span>
    </NavLink>
  );
}

function Navegacao() {
  const { tem } = useSessao();
  const { turmas } = useAplicacao();
  return (
    <nav aria-label="Navegação principal" className="relative flex flex-1 flex-col gap-5 overflow-y-auto px-3 py-4">
      <div className="space-y-0.5">
        <ItemMenu para="/" icone={LayoutDashboard} fim>
          Visão geral
        </ItemMenu>
        <ItemMenu para="/conselhos" icone={Presentation}>
          Conselhos de Classe
        </ItemMenu>
        <ItemMenu para="/relatorios" icone={ClipboardList}>
          Central de relatórios
        </ItemMenu>
        {tem("gestao", "coordenacao") && (
          <ItemMenu para="/sincronizacoes" icone={RefreshCw}>
            Sincronizações
          </ItemMenu>
        )}
      </div>
      {turmas.length > 0 && (
        <div>
          <p className="px-3 pb-1 text-xs font-semibold uppercase tracking-wide text-tinta-2/80">Turmas</p>
          <div className="space-y-0.5">
            {turmas.map((t) => (
              <ItemMenu key={t.id} para={`/turmas/${t.id}`} icone={School}>
                {t.nome}
              </ItemMenu>
            ))}
          </div>
        </div>
      )}
      <div>
        <p className="px-3 pb-1 text-xs font-semibold uppercase tracking-wide text-tinta-2/80">Administração</p>
        <div className="space-y-0.5">
          {tem("gestao") && (
            <ItemMenu para="/admin/usuarios" icone={UserCog}>
              Usuários
            </ItemMenu>
          )}
          <ItemMenu para="/admin/configuracoes" icone={Settings}>
            Parâmetros
          </ItemMenu>
          {tem("gestao") && (
            <ItemMenu para="/admin/auditoria" icone={ScrollText}>
              Auditoria LGPD
            </ItemMenu>
          )}
        </div>
      </div>
    </nav>
  );
}

function IndicadorSync() {
  const { syncStatus, abrirSync } = useAplicacao();
  const { tem } = useSessao();
  const job = syncStatus?.em_execucao;
  const fila = syncStatus?.na_fila.length ?? 0;
  if (!job && !fila) {
    const ultima = syncStatus?.ultima_concluida;
    return ultima ? (
      <span className="hidden text-xs text-tinta-2 md:inline">
        Dados de {new Date(ultima.finalizado_em ?? ultima.created_at).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" })}
        {syncStatus?.modo_coletor === "mock" && " (simulado)"}
      </span>
    ) : null;
  }
  const conteudo = (
    <>
      <Loader2 className="size-3.5 animate-spin" aria-hidden />
      {job ? `Sincronizando ${Math.round(job.progresso)}%` : "Sincronização na fila"}
    </>
  );
  return tem("gestao", "coordenacao") ? (
    <button
      type="button"
      onClick={() => abrirSync(job?.id)}
      className="inline-flex items-center gap-1.5 rounded-full bg-marca-50 px-3 py-1 text-xs font-medium text-marca-700 hover:bg-marca-100"
    >
      {conteudo}
    </button>
  ) : (
    <span className="inline-flex items-center gap-1.5 rounded-full bg-marca-50 px-3 py-1 text-xs font-medium text-marca-700">{conteudo}</span>
  );
}

export function Layout() {
  const usuario = useUsuario();
  const { sair, tem } = useSessao();
  const { anos, ano, definirAno, syncAberta, abrirSync, fecharSync } = useAplicacao();
  const [menuAberto, setMenuAberto] = useState(false);
  const local = useLocation();

  useEffect(() => {
    setMenuAberto(false);
  }, [local.pathname]);

  return (
    <div className="flex min-h-screen">
      <aside
        className={cx(
          "fixed inset-y-0 left-0 z-40 flex w-64 flex-col border-r border-borda bg-white transition-transform lg:sticky lg:top-0 lg:h-screen lg:translate-x-0",
          menuAberto ? "translate-x-0 shadow-xl" : "-translate-x-full",
        )}
      >
        <div className="flex h-14 items-center justify-between gap-2 border-b border-grade px-4">
          <Link to="/" className="flex items-center gap-2 font-semibold">
            <img src="/favicon.svg" alt="" className="size-7" />
            SIGE Conselho
          </Link>
          <button type="button" className="rounded-md p-1 lg:hidden" onClick={() => setMenuAberto(false)} aria-label="Fechar menu">
            <X className="size-5" aria-hidden />
          </button>
        </div>
        <Navegacao />
        <div className="border-t border-grade p-3">
          <div className="px-2 pb-2">
            <p className="truncate text-sm font-medium">{usuario.nome}</p>
            <p className="truncate text-xs text-tinta-2">
              {ROTULO_PERFIL[usuario.perfil]} · {usuario.email}
            </p>
          </div>
          <div className="flex gap-1">
            <LinkBotao to="/trocar-senha" variante="fantasma" tamanho="sm" icone={KeyRound} className="flex-1">
              Senha
            </LinkBotao>
            <Botao variante="fantasma" tamanho="sm" icone={LogOut} className="flex-1" onClick={() => sair()}>
              Sair
            </Botao>
          </div>
        </div>
      </aside>
      {menuAberto && <div className="fixed inset-0 z-30 bg-black/30 lg:hidden" onClick={() => setMenuAberto(false)} aria-hidden />}

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-20 flex h-14 items-center gap-3 border-b border-borda bg-white/95 px-4 backdrop-blur lg:px-6">
          <button type="button" className="rounded-md p-1.5 lg:hidden" onClick={() => setMenuAberto(true)} aria-label="Abrir menu">
            <Menu className="size-5" aria-hidden />
          </button>
          <label className="flex items-center gap-2 text-sm text-tinta-2">
            Ano letivo
            <Selecao
              className="h-8 w-24"
              value={ano ?? ""}
              onChange={(e) => definirAno(Number(e.target.value))}
              disabled={anos.length < 2}
            >
              {anos.map((a) => (
                <option key={a} value={a}>
                  {a}
                </option>
              ))}
            </Selecao>
          </label>
          <div className="ml-auto flex items-center gap-3">
            <IndicadorSync />
            {tem("gestao") && (
              <Botao variante="primario" tamanho="sm" icone={RefreshCw} onClick={() => abrirSync()}>
                Sincronizar SIGE
              </Botao>
            )}
          </div>
        </header>
        <main className="mx-auto w-full max-w-[1400px] flex-1 px-4 py-6 lg:px-6">
          <Outlet />
        </main>
      </div>
      {syncAberta && <SyncModal jobInicial={syncAberta.jobId} aoFechar={fecharSync} />}
    </div>
  );
}
