import { Download, Ellipsis, GraduationCap, ListOrdered, LogOut, SlidersHorizontal, Stethoscope, Users } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { NavLink, Outlet, useLocation, useNavigate } from "react-router";

import { useSessao } from "../estado/Sessao";
import { baixarJson } from "../lib/arquivo";
import { Criterios } from "./Criterios";
import { FaixaLeitura } from "./Leitura";
import { Botao, Etiqueta, Menu, cx, type ItemMenu } from "./ui";

const AVISO_DOWNLOAD =
  "O arquivo terá nomes, notas e faltas de estudantes (dados pessoais protegidos pela LGPD).\n\n" +
  "Guarde-o só em local seguro da escola, não envie por aplicativos de mensagem e nunca o publique. Baixar agora?";

const classeNav = ({ isActive }: { isActive: boolean }) =>
  cx(
    "inline-flex h-9 items-center gap-1.5 rounded-lg px-3 text-sm font-medium",
    isActive ? "bg-marca-50 text-marca-700" : "text-tinta-2 hover:bg-black/5 hover:text-tinta",
  );

export function Layout() {
  const { dados, sige, sair } = useSessao();
  const navegar = useNavigate();
  const { pathname } = useLocation();
  const conteudo = useRef<HTMLElement>(null);
  const [criteriosAbertos, setCriteriosAbertos] = useState(false);

  // Troca de página: volta ao topo e leva o foco ao conteúdo (leitores de tela anunciam a nova página).
  useEffect(() => {
    window.scrollTo(0, 0);
    conteudo.current?.focus({ preventScroll: true });
  }, [pathname]);

  const conectado = dados !== null || sige !== null;
  const mais: ItemMenu[] = [];
  if (dados) {
    mais.push({ rotulo: "Critérios da escola", icone: SlidersHorizontal, aoEscolher: () => setCriteriosAbertos(true) });
    mais.push({
      rotulo: "Baixar os dados (.json)",
      icone: Download,
      aoEscolher: () => {
        if (dados.origem !== "sige" || window.confirm(AVISO_DOWNLOAD)) baixarJson(dados);
      },
    });
  }
  if (sige) mais.push({ rotulo: "Diagnóstico do SIGE", icone: Stethoscope, aoEscolher: () => navegar("/sige") });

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
            {dados?.origem === "exemplo" && <Etiqueta tom="alerta">Exemplo</Etiqueta>}
          </div>
          {conectado && (
            <nav aria-label="Principal" className="flex items-center gap-1 sm:ml-4">
              <NavLink to="/turmas" className={classeNav}>
                <Users className="size-4" aria-hidden /> Turmas
              </NavLink>
              {dados && (
                <NavLink to="/ranking" className={classeNav}>
                  <ListOrdered className="size-4" aria-hidden /> Ranking
                </NavLink>
              )}
            </nav>
          )}
          {conectado && (
            <div className="ml-auto flex items-center gap-1">
              {mais.length > 0 && <Menu rotulo="Mais" icone={Ellipsis} itens={mais} />}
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
            </div>
          )}
        </div>
      </header>
      {pathname !== "/turmas" && <FaixaLeitura />}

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
