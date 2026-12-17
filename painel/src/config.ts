/** Endereço do intermediário (Cloudflare Worker), definido no build. Vazio = login real desativado. */
export const URL_INTERMEDIARIO = (import.meta.env.VITE_INTERMEDIARIO_URL ?? "").trim();
