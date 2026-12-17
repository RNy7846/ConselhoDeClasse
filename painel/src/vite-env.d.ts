/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_INTERMEDIARIO_URL?: string;
  readonly VITE_BASE?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
