import { KeyRound } from "lucide-react";
import { useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router";

import { ErroApi } from "../api/cliente";
import { useSessao, useUsuario } from "../auth/Sessao";
import { useNotificacoes } from "../components/Notificacoes";
import { Aviso, Botao, CaixaErro, Campo, Entrada } from "../components/ui";

function problemasDaSenha(senha: string): string[] {
  const p: string[] = [];
  if (senha.length < 10) p.push("ao menos 10 caracteres");
  if (!/[A-Za-zÀ-ÿ]/.test(senha)) p.push("uma letra");
  if (!/\d/.test(senha)) p.push("um dígito");
  return p;
}

export function TrocarSenha() {
  const usuario = useUsuario();
  const { trocarSenha, sair } = useSessao();
  const avisos = useNotificacoes();
  const navegar = useNavigate();
  const [atual, setAtual] = useState("");
  const [nova, setNova] = useState("");
  const [confirmacao, setConfirmacao] = useState("");
  const [erro, setErro] = useState<unknown>(null);
  const [enviando, setEnviando] = useState(false);

  const problemas = nova ? problemasDaSenha(nova) : [];
  const diferentes = confirmacao.length > 0 && confirmacao !== nova;
  const valido = atual && nova && !problemas.length && confirmacao === nova;

  async function enviar(e: FormEvent) {
    e.preventDefault();
    if (!valido) return;
    setErro(null);
    setEnviando(true);
    try {
      await trocarSenha(atual, nova);
      avisos.sucesso("Senha alterada. As outras sessões abertas foram encerradas.");
      navegar("/", { replace: true });
    } catch (err) {
      setErro(err);
    } finally {
      setEnviando(false);
      setAtual("");
    }
  }

  const erroCampo = erro instanceof ErroApi ? erro.doCampo("nova_senha") : undefined;

  return (
    <main className="flex min-h-screen items-center justify-center bg-plano px-4">
      <form onSubmit={enviar} className="w-full max-w-md space-y-4 rounded-xl border border-borda bg-white p-6 shadow-sm" noValidate>
        <div className="flex items-center gap-2">
          <KeyRound className="size-5 text-marca-600" aria-hidden />
          <h1 className="text-lg font-semibold">Trocar senha</h1>
        </div>
        {usuario.deve_trocar_senha && (
          <Aviso tom="alerta">Por segurança, defina uma nova senha antes de continuar, {usuario.nome.split(" ")[0]}.</Aviso>
        )}
        {Boolean(erro) && !erroCampo && <CaixaErro erro={erro} />}
        <Campo rotulo="Senha atual">
          {(p) => <Entrada {...p} type="password" autoComplete="current-password" value={atual} onChange={(e) => setAtual(e.target.value)} />}
        </Campo>
        <Campo
          rotulo="Nova senha"
          erro={erroCampo ?? (problemas.length ? `A senha precisa de ${problemas.join(", ")}.` : undefined)}
          dica="Mínimo de 10 caracteres, com letras e números."
        >
          {(p) => <Entrada {...p} type="password" autoComplete="new-password" value={nova} onChange={(e) => setNova(e.target.value)} />}
        </Campo>
        <Campo rotulo="Confirme a nova senha" erro={diferentes ? "As senhas não coincidem." : undefined}>
          {(p) => (
            <Entrada {...p} type="password" autoComplete="new-password" value={confirmacao} onChange={(e) => setConfirmacao(e.target.value)} />
          )}
        </Campo>
        <div className="flex items-center justify-between gap-3 pt-1">
          {usuario.deve_trocar_senha ? (
            <button type="button" className="text-sm text-tinta-2 underline" onClick={() => sair()}>
              Sair
            </button>
          ) : (
            <Link to="/" className="text-sm text-tinta-2 underline">
              Cancelar
            </Link>
          )}
          <Botao type="submit" variante="primario" carregando={enviando} disabled={!valido}>
            Salvar nova senha
          </Botao>
        </div>
      </form>
    </main>
  );
}
