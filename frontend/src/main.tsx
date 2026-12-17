import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router";

import { App } from "./App";
import { ProvedorSessao } from "./auth/Sessao";
import { ProvedorNotificacoes } from "./components/Notificacoes";
import "./index.css";

const raiz = document.getElementById("root");
if (!raiz) throw new Error("Elemento #root ausente");

createRoot(raiz).render(
  <StrictMode>
    <BrowserRouter>
      <ProvedorSessao>
        <ProvedorNotificacoes>
          <App />
        </ProvedorNotificacoes>
      </ProvedorSessao>
    </BrowserRouter>
  </StrictMode>,
);
