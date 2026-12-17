/// <reference types="vitest/config" />
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig, loadEnv } from "vite";

// Em desenvolvimento, /api é encaminhado ao backend (uvicorn na porta 8000): mesma origem,
// sem CORS e com o stream SSE da sincronização passando direto.
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, ".", "");
  const backend = env.VITE_BACKEND_URL || "http://127.0.0.1:8000";
  return {
    plugins: [react(), tailwindcss()],
    server: {
      port: 5173,
      strictPort: true,
      proxy: { "/api": { target: backend, changeOrigin: false } },
    },
    preview: { port: 4173, proxy: { "/api": { target: backend } } },
    build: {
      sourcemap: false,
      rollupOptions: {
        // Bibliotecas em pacotes próprios: mudam pouco e ficam em cache entre versões do app.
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
