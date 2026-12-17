import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { HashRouter } from "react-router";

import { App } from "./App";
import { ProvedorSessao } from "./estado/Sessao";
import "./index.css";
import { estaEmMoldura } from "./lib/seguranca";
import { iniciarTiposConfiaveis } from "./lib/tiposConfiaveis";
import { EmMoldura } from "./paginas/EmMoldura";

const raiz = document.getElementById("root");
if (!raiz) throw new Error("Elemento #root ausente");

iniciarTiposConfiaveis();

// Dentro de uma moldura (iframe) de outro site o painel não abre: proteção contra "clickjacking".
// HashRouter: o GitHub Pages não reescreve rotas, e o que vem depois do # nunca vai a servidor algum.
createRoot(raiz).render(
  estaEmMoldura(window) ? (
    <EmMoldura />
  ) : (
    <StrictMode>
      <HashRouter>
        <ProvedorSessao>
          <App />
        </ProvedorSessao>
      </HashRouter>
    </StrictMode>
  ),
);
