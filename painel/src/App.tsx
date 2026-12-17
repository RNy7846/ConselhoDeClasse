import type { ReactNode } from "react";
import { Navigate, Route, Routes } from "react-router";

import { Layout } from "./componentes/Layout";
import { useSessao } from "./estado/Sessao";
import { Aluno } from "./paginas/Aluno";
import { Conectado } from "./paginas/Conectado";
import { Entrada } from "./paginas/Entrada";
import { ImpressaoTurma } from "./paginas/ImpressaoTurma";
import { NaoEncontrado } from "./paginas/NaoEncontrado";
import { RankingEscola } from "./paginas/RankingEscola";
import { Turma } from "./paginas/Turma";
import { Turmas } from "./paginas/Turmas";

function ComDados({ children }: { children: ReactNode }) {
  const { dados } = useSessao();
  return dados ? children : <Navigate to="/" replace />;
}

function ComSige({ children }: { children: ReactNode }) {
  const { sige } = useSessao();
  return sige ? children : <Navigate to="/" replace />;
}

export function App() {
  return (
    <Routes>
      <Route element={<Layout />}>
        <Route index element={<Entrada />} />
        <Route
          path="sige"
          element={
            <ComSige>
              <Conectado />
            </ComSige>
          }
        />
        <Route
          path="turmas"
          element={
            <ComDados>
              <Turmas />
            </ComDados>
          }
        />
        <Route
          path="ranking"
          element={
            <ComDados>
              <RankingEscola />
            </ComDados>
          }
        />
        <Route
          path="turmas/:turma"
          element={
            <ComDados>
              <Turma />
            </ComDados>
          }
        />
        <Route
          path="turmas/:turma/alunos/:aluno"
          element={
            <ComDados>
              <Aluno />
            </ComDados>
          }
        />
        <Route path="*" element={<NaoEncontrado />} />
      </Route>
      <Route
        path="turmas/:turma/imprimir"
        element={
          <ComDados>
            <ImpressaoTurma />
          </ComDados>
        }
      />
    </Routes>
  );
}
