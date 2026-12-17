/// <reference types="vitest/config" />
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig, loadEnv, type Plugin } from "vite";

import { montarCsp, validarIntermediario } from "./src/lib/seguranca";

/**
 * Política de segurança de conteúdo (CSP) só no build publicado: o painel só carrega o próprio
 * código, só conversa com o intermediário configurado e usa Trusted Types (ver src/lib/seguranca.ts).
 * (Em desenvolvimento o Vite precisa de scripts inline e WebSocket, então ela fica de fora.)
 * Um VITE_INTERMEDIARIO_URL inválido (http fora do localhost, com usuário, ? ou #) para o build.
 */
function politicaSeguranca(intermediario: string): Plugin {
  let endereco: string | null = null;
  if (intermediario.trim()) {
    try {
      endereco = validarIntermediario(intermediario);
    } catch (e) {
      throw new Error(`VITE_INTERMEDIARIO_URL inválida: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  const csp = montarCsp(endereco);
  return {
    name: "politica-seguranca",
    apply: "build",
    transformIndexHtml: (html) =>
      html.replace("<!--CSP-->", `<meta http-equiv="Content-Security-Policy" content="${csp}" />`),
  };
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, ".", "");
  return {
    // Endereços relativos: o mesmo build funciona em usuario.github.io/ e em
    // usuario.github.io/<repositório>/ (as rotas ficam depois do #). VITE_BASE força outro.
    base: env.VITE_BASE || "./",
    plugins: [react(), tailwindcss(), politicaSeguranca(env.VITE_INTERMEDIARIO_URL ?? "")],
    server: { port: 5173, strictPort: true },
    preview: { port: 4173 },
    build: {
      sourcemap: false,
      // Navegadores atuais já pré-carregam módulos; sem o polyfill não há código extra de rede.
      modulePreload: { polyfill: false },
      rollupOptions: {
        output: {
          manualChunks: {
            react: ["react", "react-dom", "react-router"],
            graficos: ["recharts"],
            icones: ["lucide-react"],
          },
        },
      },
    },
    test: { environment: "node", include: ["src/**/*.test.ts"] },
  };
});
