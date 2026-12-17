// Menu de exportação (PDF, Excel, CSV). Todo documento traz dados nominais de estudantes:
// o backend registra cada download na auditoria (LGPD), e o menu avisa isso ao usuário.

import { ChevronDown, Download, FileSpreadsheet, FileText, ShieldCheck, type LucideIcon } from "lucide-react";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import { useNotificacoes } from "./Notificacoes";
import { Botao, cx } from "./ui";

export interface OpcaoExportacao {
  chave: string;
  rotulo: string;
  descricao?: string;
  icone?: LucideIcon;
  acao: () => Promise<string>;
}

export const ICONE_PDF = FileText;
export const ICONE_PLANILHA = FileSpreadsheet;

/** Executa um download com aviso de sucesso/erro; impede cliques repetidos enquanto gera. */
export function useExportar() {
  const avisos = useNotificacoes();
  const [exportando, setExportando] = useState<string | null>(null);
  const ativo = useRef(false);

  const exportar = useCallback(
    async (chave: string, acao: () => Promise<string>): Promise<boolean> => {
      if (ativo.current) return false;
      ativo.current = true;
      setExportando(chave);
      try {
        const nome = await acao();
        avisos.sucesso(`Download iniciado: ${nome}`);
        return true;
      } catch (erro) {
        avisos.erro(erro);
        return false;
      } finally {
        ativo.current = false;
        setExportando(null);
      }
    },
    [avisos],
  );

  return { exportando, exportar };
}

export function MenuExportar({
  opcoes,
  rotulo = "Exportar",
  alinhamento = "direita",
}: {
  opcoes: OpcaoExportacao[];
  rotulo?: string;
  alinhamento?: "direita" | "esquerda";
}) {
  const [aberto, setAberto] = useState(false);
  const { exportando, exportar } = useExportar();
  const raiz = useRef<HTMLDivElement>(null);
  const botao = useRef<HTMLButtonElement>(null);
  const devolverFoco = useRef(false);
  const idMenu = useId();

  // O botão fica desabilitado enquanto o arquivo é gerado; o foco volta a ele só depois que
  // a nova renderização o reabilita (focar um botão desabilitado não tem efeito).
  useEffect(() => {
    if (exportando === null && devolverFoco.current) {
      devolverFoco.current = false;
      botao.current?.focus();
    }
  }, [exportando]);

  useEffect(() => {
    if (!aberto) return;
    function fora(e: MouseEvent) {
      if (raiz.current && !raiz.current.contains(e.target as Node)) setAberto(false);
    }
    function tecla(e: KeyboardEvent) {
      if (e.key === "Escape") {
        setAberto(false);
        botao.current?.focus();
      }
    }
    document.addEventListener("mousedown", fora);
    document.addEventListener("keydown", tecla);
    // Foco no primeiro item ao abrir, para uso pelo teclado.
    raiz.current?.querySelector<HTMLButtonElement>("[role=menuitem]")?.focus();
    return () => {
      document.removeEventListener("mousedown", fora);
      document.removeEventListener("keydown", tecla);
    };
  }, [aberto]);

  function navegar(e: React.KeyboardEvent<HTMLDivElement>) {
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    e.preventDefault();
    const itens = Array.from(raiz.current?.querySelectorAll<HTMLButtonElement>("[role=menuitem]") ?? []);
    const atual = itens.indexOf(document.activeElement as HTMLButtonElement);
    const proximo = e.key === "ArrowDown" ? (atual + 1) % itens.length : (atual - 1 + itens.length) % itens.length;
    itens[proximo]?.focus();
  }

  function escolher(opcao: OpcaoExportacao) {
    setAberto(false);
    devolverFoco.current = true;
    void exportar(opcao.chave, opcao.acao);
  }

  return (
    <div ref={raiz} className="relative">
      <Botao
        ref={botao}
        icone={Download}
        carregando={exportando !== null}
        aria-haspopup="menu"
        aria-expanded={aberto}
        aria-controls={aberto ? idMenu : undefined}
        onClick={() => setAberto((a) => !a)}
      >
        {exportando ? "Gerando…" : rotulo}
        <ChevronDown className={cx("size-4 transition-transform", aberto && "rotate-180")} aria-hidden />
      </Botao>
      {aberto && (
        <div
          id={idMenu}
          role="menu"
          aria-label={rotulo}
          onKeyDown={navegar}
          className={cx(
            "absolute z-30 mt-1 w-72 overflow-hidden rounded-lg border border-borda bg-white py-1 shadow-lg",
            alinhamento === "direita" ? "right-0" : "left-0",
          )}
        >
          {opcoes.map((o) => {
            const Icone = o.icone ?? Download;
            return (
              <button
                key={o.chave}
                type="button"
                role="menuitem"
                onClick={() => escolher(o)}
                className="flex w-full items-start gap-2.5 px-3 py-2 text-left hover:bg-marca-50 focus:bg-marca-50 focus:outline-none"
              >
                <Icone className="mt-0.5 size-4 shrink-0 text-marca-700" aria-hidden />
                <span className="min-w-0">
                  <span className="block text-sm font-medium text-tinta">{o.rotulo}</span>
                  {o.descricao && <span className="block text-xs text-tinta-2">{o.descricao}</span>}
                </span>
              </button>
            );
          })}
          <p className="mt-1 flex items-start gap-1.5 border-t border-grade px-3 pt-2 pb-1.5 text-xs text-tinta-2">
            <ShieldCheck className="mt-px size-3.5 shrink-0" aria-hidden />
            Contém dados pessoais de estudantes. O download fica registrado na auditoria (LGPD).
          </p>
        </div>
      )}
    </div>
  );
}
