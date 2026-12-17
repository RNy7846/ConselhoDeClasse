import { LogIn, ShieldCheck } from "lucide-react";
import { useState, type FormEvent } from "react";
import { Navigate, useLocation, useNavigate } from "react-router";

import { ErroApi } from "../api/cliente";
import { useSessao } from "../auth/Sessao";
import { Aviso, Botao, CaixaErro, Campo, Entrada } from "../components/ui";

export function Login() {
  const { usuario, entrar, aviso } = useSessao();
  const navegar = useNavigate();
  const local = useLocation();
  const destino = (local.state as { de?: string } | null)?.de ?? "/";
  const [email, setEmail] = useState("");
  const [senha, setSenha] = useState("");
  const [erro, setErro] = useState<unknown>(null);
  const [enviando, setEnviando] = useState(false);

  if (usuario) return <Navigate to={usuario.deve_trocar_senha ? "/trocar-senha" : destino} replace />;

  async function enviar(e: FormEvent) {
    e.preventDefault();
    setErro(null);
    setEnviando(true);
    try {
      const u = await entrar(email.trim(), senha);
      setSenha("");
      navegar(u.deve_trocar_senha ? "/trocar-senha" : destino, { replace: true });
    } catch (err) {
      setErro(err);
      setSenha("");
    } finally {
      setEnviando(false);
    }
  }

  const bloqueado = erro instanceof ErroApi && erro.status === 429;

  return (
    <main className="flex min-h-screen items-center justify-center bg-plano px-4">
      <div className="w-full max-w-sm">
        <div className="mb-6 flex items-center gap-3">
          <img src="/favicon.svg" alt="" className="size-10" />
          <div>
            <h1 className="text-xl font-semibold">SIGE Conselho</h1>
            <p className="text-sm text-tinta-2">Apoio aos Conselhos de Classe</p>
          </div>
        </div>
        <form onSubmit={enviar} className="space-y-4 rounded-xl border border-borda bg-white p-6 shadow-sm" noValidate>
          {aviso && <Aviso tom="alerta">{aviso}</Aviso>}
          {Boolean(erro) && <CaixaErro erro={erro} />}
          <Campo rotulo="E-mail">
            {(p) => (
              <Entrada
                {...p}
                type="email"
                autoComplete="username"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            )}
          </Campo>
          <Campo rotulo="Senha">
            {(p) => (
              <Entrada
                {...p}
                type="password"
                autoComplete="current-password"
                required
                value={senha}
                onChange={(e) => setSenha(e.target.value)}
              />
            )}
          </Campo>
          <Botao
            type="submit"
            variante="primario"
            icone={LogIn}
            className="w-full"
            carregando={enviando}
            disabled={!email || !senha || bloqueado}
          >
            Entrar
          </Botao>
        </form>
        <p className="mt-4 flex items-start gap-2 text-xs text-tinta-2">
          <ShieldCheck className="size-4 shrink-0" aria-hidden />
          Esta senha é a da plataforma, não a do SIGE. Os acessos ficam registrados para fins de
          auditoria (LGPD).
        </p>
      </div>
    </main>
  );
}
