import { Download, GraduationCap, ListOrdered, LogOut, PlugZap, SlidersHorizontal, Users } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { NavLink, Outlet, useLocation, useNavigate } from "react-router";

import { useSessao } from "../estado/Sessao";
import { baixarJson } from "../lib/arquivo";
import { Criterios } from "./Criterios";
import { Botao, Etiqueta, cx } from "./ui";

const AVISO_DOWNLOAD =
  "O arquivo terá nomes, notas e faltas de estudantes (dados pessoais protegidos pela LGPD).\n\n" +
  "Guarde-o só em local seguro da escola, não envie por aplicativos de mensagem e nunca o publique. Baixar agora?";

const classeNav = ({ isActive }: { isActive: boolean }) =>
  cx(
    "inline-flex h-9 items-center gap-1.5 rounded-lg px-3 text-sm font-medium",
    isActive ? "bg-marca-50 text-marca-700" : "text-tinta-2 hover:bg-black/5 hover:text-tinta",
  );

export function Layout() {
  const { dados, sige, coleta, sair } = useSessao();
  const navegar = useNavigate();
  const { pathname } = useLocation();
  const conteudo = useRef<HTMLElement>(null);
  const [criteriosAbertos, setCriteriosAbertos] = useState(false);

  // Troca de página: volta ao topo e leva o foco ao conteúdo (leitores de tela anunciam a nova página).
  useEffect(() => {
    window.scrollTo(0, 0);
    conteudo.current?.focus({ preventScroll: true });
  }, [pathname]);

  return (
    <div className="flex min-h-screen flex-col">
      <a
        href="#conteudo"
        onClick={(e) => {
          // Com HashRouter, "#conteudo" viraria uma rota: só move o foco para o conteúdo.
          e.preventDefault();
          conteudo.current?.focus();
        }}
        className="sr-only focus:not-sr-only focus:absolute focus:left-3 focus:top-3 focus:z-50 focus:rounded-lg focus:bg-white focus:px-3 focus:py-2 focus:shadow">
        Pular para o conteúdo
      </a>
      <header className="border-b border-borda bg-superficie print:hidden">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3 sm:px-6">
          <div className="flex min-w-0 items-center gap-2">
            <GraduationCap className="size-6 text-marca-600" aria-hidden />
            <span className="font-semibold text-tinta">Painel Pedagógico</span>
            {dados && (
              <Etiqueta tom={dados.origem === "exemplo" ? "alerta" : "marca"}>
                {dados.origem === "exemplo" ? "Dados fictícios (exemplo)" : "Dados do SIGE — só nesta aba"}
              </Etiqueta>
            )}
          </div>
          <nav aria-label="Principal" className="ml-auto flex flex-wrap items-center gap-1">
            {dados && (
              <NavLink to="/turmas" className={classeNav}>
                <Users className="size-4" aria-hidden /> Turmas
              </NavLink>
            )}
            {dados && (
              <NavLink to="/ranking" className={classeNav}>
                <ListOrdered className="size-4" aria-hidden /> Ranking
              </NavLink>
            )}
            {sige && (
              <NavLink to="/sige" className={classeNav}>
                <PlugZap className="size-4" aria-hidden /> SIGE
              </NavLink>
            )}
            {dados && (
              <>
                <Botao variante="fantasma" icone={SlidersHorizontal} onClick={() => setCriteriosAbertos(true)}>
                  Critérios
                </Botao>
                <Botao
                  variante="fantasma"
                  icone={Download}
                  onClick={() => {
                    if (dados.origem !== "sige" || window.confirm(AVISO_DOWNLOAD)) baixarJson(dados);
                  }}
                  title="Baixar os dados desta aba em um arquivo .json"
                >
                  Baixar JSON
                </Botao>
              </>
            )}
            {(dados || sige) && (
              <Botao
                variante="secundario"
                icone={LogOut}
                onClick={() => {
                  sair();
                  navegar("/");
                }}
                title="Apaga os dados e a sessão do SIGE desta aba"
              >
                Sair
              </Botao>
            )}
          </nav>
        </div>
      </header>
      {coleta?.situacao === "lendo" && pathname !== "/sige" && (
        <div className="border-b border-marca-100 bg-marca-50 print:hidden" aria-live="polite">
          <p className="mx-auto max-w-7xl px-4 py-2 text-sm text-marca-800 sm:px-6">
            Lendo as notas no SIGE
            {coleta.totalTurmas ? ` (turma ${Math.min(coleta.turmasLidas + 1, coleta.totalTurmas)} de ${coleta.totalTurmas})` : ""}. As turmas
            aparecem aqui assim que ficam prontas.{" "}
            <NavLink to="/sige" className="font-medium underline">
              Ver andamento
            </NavLink>
          </p>
        </div>
      )}

      <main id="conteudo" ref={conteudo} tabIndex={-1} className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 outline-none sm:px-6 print:max-w-none print:p-0">
        <Outlet />
      </main>

      <footer className="border-t border-borda bg-superficie print:hidden">
        <p className="mx-auto max-w-7xl px-4 py-3 text-xs text-tinta-2 sm:px-6">
          Este site não é o SIGE oficial nem é mantido pela SEDUC. Os dados ficam apenas na memória desta aba e somem ao sair,
          recarregar ou fechar a página.
        </p>
      </footer>
      {criteriosAbertos && <Criterios aoFechar={() => setCriteriosAbertos(false)} />}
    </div>
  );
}
