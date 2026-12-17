import { CheckCircle2, OctagonAlert, X } from "lucide-react";
import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from "react";

import { mensagemDeErro } from "../api/cliente";

interface Notificacao {
  id: number;
  tipo: "sucesso" | "erro";
  texto: string;
}

interface Api {
  sucesso: (texto: string) => void;
  erro: (erro: unknown) => void;
}

const Contexto = createContext<Api | null>(null);

export function ProvedorNotificacoes({ children }: { children: ReactNode }) {
  const [lista, setLista] = useState<Notificacao[]>([]);
  const proximo = useRef(1);

  const remover = useCallback((id: number) => setLista((l) => l.filter((n) => n.id !== id)), []);
  const adicionar = useCallback(
    (tipo: Notificacao["tipo"], texto: string) => {
      const id = proximo.current++;
      setLista((l) => [...l.slice(-3), { id, tipo, texto }]);
      setTimeout(() => remover(id), tipo === "erro" ? 8000 : 4000);
    },
    [remover],
  );
  const api = useMemo<Api>(
    () => ({ sucesso: (t) => adicionar("sucesso", t), erro: (e) => adicionar("erro", mensagemDeErro(e)) }),
    [adicionar],
  );

  return (
    <Contexto.Provider value={api}>
      {children}
      <div aria-live="polite" className="pointer-events-none fixed bottom-4 right-4 z-[60] flex w-80 flex-col gap-2">
        {lista.map((n) => (
          <div
            key={n.id}
            role={n.tipo === "erro" ? "alert" : "status"}
            className="pointer-events-auto flex items-start gap-2.5 rounded-lg border border-borda bg-white px-3.5 py-3 text-sm shadow-lg"
          >
            {n.tipo === "erro" ? (
              <OctagonAlert className="mt-0.5 size-4 shrink-0 text-critico" aria-hidden />
            ) : (
              <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-bom" aria-hidden />
            )}
            <p className="flex-1 text-tinta">{n.texto}</p>
            <button type="button" onClick={() => remover(n.id)} className="text-tinta-2" aria-label="Fechar aviso">
              <X className="size-4" aria-hidden />
            </button>
          </div>
        ))}
      </div>
    </Contexto.Provider>
  );
}

export function useNotificacoes(): Api {
  const ctx = useContext(Contexto);
  if (!ctx) throw new Error("useNotificacoes fora do provedor");
  return ctx;
}
