import type { ReactNode } from "react";
import { Navigate, Outlet, Route, Routes, useLocation } from "react-router";

import type { Perfil } from "./api/tipos";
import { ProvedorAplicacao } from "./app/Contexto";
import { useSessao } from "./auth/Sessao";
import { Layout } from "./components/Layout";
import { Carregando } from "./components/ui";
import { Aluno } from "./pages/Aluno";
import { Auditoria } from "./pages/Auditoria";
import { Configuracoes } from "./pages/Configuracoes";
import { Conselhos } from "./pages/Conselhos";
import { Login } from "./pages/Login";
import { NaoEncontrado, SemPermissao } from "./pages/NaoEncontrado";
import { Relatorios } from "./pages/Relatorios";
import { Sincronizacoes } from "./pages/Sincronizacoes";
import { Telao } from "./pages/Telao";
import { TrocarSenha } from "./pages/TrocarSenha";
import { Turma } from "./pages/Turma";
import { Usuarios } from "./pages/Usuarios";
import { VisaoGeral } from "./pages/VisaoGeral";

function Protegida() {
  const { usuario, iniciando } = useSessao();
  const local = useLocation();
  if (iniciando) return <Carregando texto="Verificando sessão…" className="min-h-screen" />;
  if (!usuario) return <Navigate to="/login" replace state={{ de: local.pathname + local.search }} />;
  if (usuario.deve_trocar_senha && local.pathname !== "/trocar-senha") {
    return <Navigate to="/trocar-senha" replace />;
  }
  return <Outlet />;
}

/** Área liberada (senha já trocada): carrega o contexto global da aplicação. */
function AreaLogada() {
  return (
    <ProvedorAplicacao>
      <Outlet />
    </ProvedorAplicacao>
  );
}

function SoPara({ perfis, children }: { perfis: Perfil[]; children: ReactNode }) {
  const { tem } = useSessao();
  return tem(...perfis) ? children : <SemPermissao />;
}

export function App() {
  return (
    <Routes>
      <Route path="/login" element={<Login />} />
      <Route element={<Protegida />}>
        <Route path="/trocar-senha" element={<TrocarSenha />} />
        <Route element={<AreaLogada />}>
        <Route path="/conselhos/:conselhoId/telao" element={<Telao />} />
        <Route element={<Layout />}>
          <Route index element={<VisaoGeral />} />
          <Route path="turmas/:turmaId" element={<Turma />} />
          <Route path="alunos/:alunoId" element={<Aluno />} />
          <Route path="conselhos" element={<Conselhos />} />
          <Route path="relatorios" element={<Relatorios />} />
          <Route
            path="sincronizacoes"
            element={
              <SoPara perfis={["gestao", "coordenacao"]}>
                <Sincronizacoes />
              </SoPara>
            }
          />
          <Route
            path="admin/usuarios"
            element={
              <SoPara perfis={["gestao"]}>
                <Usuarios />
              </SoPara>
            }
          />
          <Route path="admin/configuracoes" element={<Configuracoes />} />
          <Route
            path="admin/auditoria"
            element={
              <SoPara perfis={["gestao"]}>
                <Auditoria />
              </SoPara>
            }
          />
          <Route path="*" element={<NaoEncontrado />} />
        </Route>
        </Route>
      </Route>
    </Routes>
  );
}
