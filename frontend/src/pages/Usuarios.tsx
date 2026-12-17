import { KeyRound, Pencil, Plus, Trash2, UserCog, Wand2 } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";

import { ErroApi } from "../api/cliente";
import { catalogo, usuarios, type UsuarioNovo } from "../api/endpoints";
import type { Disciplina, EscopoIn, Perfil, Usuario } from "../api/tipos";
import { useAplicacao } from "../app/Contexto";
import { useUsuario } from "../auth/Sessao";
import { useNotificacoes } from "../components/Notificacoes";
import { Aviso, Botao, CabecalhoPagina, CaixaErro, Campo, Carregando, Cartao, Entrada, Etiqueta, Modal, Selecao, Vazio } from "../components/ui";
import { dataHora, gerarSenha, opcoes, ROTULO_PERFIL } from "../lib/formato";
import { useRecurso } from "../lib/useRecurso";

// ------------------------------------------------------------------ editor de vínculos
function chaveEscopo(e: EscopoIn): string {
  return `${e.curso_id ?? ""}|${e.turma_id ?? ""}|${e.disciplina_id ?? ""}`;
}

function EditorEscopos({
  perfil,
  valor,
  aoMudar,
  nomesIniciais,
}: {
  perfil: Perfil;
  valor: EscopoIn[];
  aoMudar: (v: EscopoIn[]) => void;
  nomesIniciais: Record<number, string>;
}) {
  const { turmas } = useAplicacao();
  const cursos = useRecurso((s) => catalogo.cursos({ sinal: s }), []);
  const [turmaSel, setTurmaSel] = useState<number | "">("");
  const [discs, setDiscs] = useState<Disciplina[]>([]);
  // Nomes das disciplinas já vistas (vínculos existentes + turmas consultadas), para os chips.
  const [nomesDisc, setNomesDisc] = useState<Record<number, string>>(nomesIniciais);

  useEffect(() => {
    if (!turmaSel) {
      setDiscs([]);
      return;
    }
    const c = new AbortController();
    catalogo
      .disciplinas(turmaSel, { sinal: c.signal })
      .then((lista) => {
        setDiscs(lista);
        setNomesDisc((n) => ({ ...n, ...Object.fromEntries(lista.map((d) => [d.id, d.nome])) }));
      })
      .catch(() => setDiscs([]));
    return () => c.abort();
  }, [turmaSel]);

  if (perfil === "gestao") return <p className="text-sm text-tinta-2">O perfil gestão tem acesso a todas as turmas.</p>;

  const tem = (e: EscopoIn) => valor.some((v) => chaveEscopo(v) === chaveEscopo(e));
  const alternar = (e: EscopoIn) => aoMudar(tem(e) ? valor.filter((v) => chaveEscopo(v) !== chaveEscopo(e)) : [...valor, e]);
  const nomeTurma = (id?: number | null) => turmas.find((t) => t.id === id)?.nome ?? `Turma ${id}`;

  if (perfil === "coordenacao") {
    return (
      <div className="space-y-3">
        <fieldset>
          <legend className="mb-1 text-sm font-medium">Cursos inteiros</legend>
          <div className="grid gap-1 sm:grid-cols-2">
            {cursos.dados?.map((c) => (
              <label key={c.id} className="inline-flex items-center gap-2 text-sm">
                <input type="checkbox" checked={tem({ curso_id: c.id })} onChange={() => alternar({ curso_id: c.id })} />
                {c.nome}
              </label>
            ))}
          </div>
        </fieldset>
        <fieldset>
          <legend className="mb-1 text-sm font-medium">Turmas avulsas</legend>
          <div className="relative grid max-h-40 gap-1 overflow-y-auto sm:grid-cols-3">
            {turmas.map((t) => (
              <label key={t.id} className="inline-flex items-center gap-2 text-sm">
                <input type="checkbox" checked={tem({ turma_id: t.id })} onChange={() => alternar({ turma_id: t.id })} />
                {t.nome}
              </label>
            ))}
          </div>
        </fieldset>
      </div>
    );
  }

  // Professor: pares turma + disciplina
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-end gap-2">
        <label className="flex flex-col gap-1 text-sm font-medium">
          Turma
          <Selecao className="h-9 w-48" value={turmaSel} onChange={(e) => setTurmaSel(Number(e.target.value) || "")}>
            <option value="">Selecione…</option>
            {turmas.map((t) => (
              <option key={t.id} value={t.id}>
                {t.nome}
              </option>
            ))}
          </Selecao>
        </label>
      </div>
      {turmaSel !== "" && (
        <div className="grid gap-1 rounded-lg border border-grade p-2 sm:grid-cols-2">
          {discs.map((d) => (
            <label key={d.id} className="inline-flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={tem({ turma_id: turmaSel, disciplina_id: d.id })}
                onChange={() => alternar({ turma_id: turmaSel, disciplina_id: d.id })}
              />
              {d.nome}
            </label>
          ))}
          {discs.length === 0 && <p className="text-sm text-tinta-2">Sem disciplinas cadastradas nesta turma.</p>}
        </div>
      )}
      {valor.length > 0 && (
        <ul className="flex flex-wrap gap-1.5">
          {valor.map((e) => (
            <li key={chaveEscopo(e)}>
              <Etiqueta tom="marca">
                {nomeTurma(e.turma_id)} ·{" "}
                {e.disciplina_id ? (nomesDisc[e.disciplina_id] ?? `disciplina ${e.disciplina_id}`) : "todas as disciplinas"}
                <button type="button" onClick={() => alternar(e)} aria-label="Remover vínculo">
                  <Trash2 className="size-3" aria-hidden />
                </button>
              </Etiqueta>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function rotuloEscopos(u: Usuario): string {
  if (u.perfil === "gestao") return "Acesso total";
  if (!u.escopos.length) return "Sem vínculos";
  return u.escopos
    .map((e) => (e.curso_nome ? `Curso ${e.curso_nome}` : [e.turma_nome, e.disciplina_nome].filter(Boolean).join(" · ")))
    .join("; ");
}

// ------------------------------------------------------------------ modais
function FormUsuario({ usuario, aoFechar, aoSalvar }: { usuario?: Usuario; aoFechar: () => void; aoSalvar: (u: Usuario, senha?: string) => void }) {
  const editando = Boolean(usuario);
  const [nome, setNome] = useState(usuario?.nome ?? "");
  const [email, setEmail] = useState(usuario?.email ?? "");
  const [perfil, setPerfil] = useState<Perfil>(usuario?.perfil ?? "professor");
  const [ativo, setAtivo] = useState(usuario?.is_active ?? true);
  const [senha, setSenha] = useState("");
  const [escopos, setEscopos] = useState<EscopoIn[]>(
    usuario?.escopos.map((e) => ({ curso_id: e.curso_id, turma_id: e.turma_id, disciplina_id: e.disciplina_id })) ?? [],
  );
  const [erro, setErro] = useState<unknown>(null);
  const [enviando, setEnviando] = useState(false);

  useEffect(() => {
    if (!usuario || perfil !== usuario.perfil) setEscopos([]);
  }, [perfil, usuario]);

  async function enviar(e: FormEvent) {
    e.preventDefault();
    setErro(null);
    setEnviando(true);
    try {
      const vinculos = perfil === "gestao" ? [] : escopos;
      if (usuario) {
        aoSalvar(await usuarios.atualizar(usuario.id, { nome: nome.trim(), perfil, is_active: ativo, escopos: vinculos }));
      } else {
        const dados: UsuarioNovo = { nome: nome.trim(), email: email.trim(), perfil, senha_inicial: senha, escopos: vinculos };
        aoSalvar(await usuarios.criar(dados), senha);
      }
    } catch (err) {
      setErro(err);
    } finally {
      setEnviando(false);
    }
  }

  const campo = (c: string) => (erro instanceof ErroApi ? erro.doCampo(c) : undefined);
  return (
    <Modal
      titulo={editando ? `Editar ${usuario?.nome}` : "Novo usuário"}
      aoFechar={aoFechar}
      largura="max-w-2xl"
      rodape={
        <>
          <Botao onClick={aoFechar}>Cancelar</Botao>
          <Botao type="submit" form="form-usuario" variante="primario" carregando={enviando}>
            {editando ? "Salvar" : "Criar usuário"}
          </Botao>
        </>
      }
    >
      <form id="form-usuario" onSubmit={enviar} className="space-y-4">
        {Boolean(erro) && !(erro instanceof ErroApi && erro.erros.length) && <CaixaErro erro={erro} />}
        <div className="grid gap-4 sm:grid-cols-2">
          <Campo rotulo="Nome" erro={campo("nome")}>
            {(p) => <Entrada {...p} value={nome} onChange={(e) => setNome(e.target.value)} required />}
          </Campo>
          <Campo rotulo="E-mail" erro={campo("email")}>
            {(p) => <Entrada {...p} type="email" value={email} onChange={(e) => setEmail(e.target.value)} disabled={editando} required />}
          </Campo>
          <Campo rotulo="Perfil">
            {(p) => (
              <Selecao {...p} value={perfil} onChange={(e) => setPerfil(e.target.value as Perfil)}>
                {opcoes(ROTULO_PERFIL).map((o) => (
                  <option key={o.valor} value={o.valor}>
                    {o.rotulo}
                  </option>
                ))}
              </Selecao>
            )}
          </Campo>
          {editando ? (
            <label className="flex items-center gap-2 self-end pb-2 text-sm">
              <input type="checkbox" checked={ativo} onChange={(e) => setAtivo(e.target.checked)} />
              Usuário ativo
            </label>
          ) : (
            <Campo rotulo="Senha inicial" erro={campo("senha_inicial")} dica="O usuário troca no primeiro acesso.">
              {(p) => (
                <div className="flex gap-2">
                  <Entrada {...p} type="text" autoComplete="off" value={senha} onChange={(e) => setSenha(e.target.value)} required />
                  <Botao icone={Wand2} onClick={() => setSenha(gerarSenha())} title="Gerar senha forte" aria-label="Gerar senha forte" />
                </div>
              )}
            </Campo>
          )}
        </div>
        <div>
          <p className="mb-2 text-sm font-semibold">Vínculos de acesso</p>
          <EditorEscopos
            perfil={perfil}
            valor={escopos}
            aoMudar={setEscopos}
            nomesIniciais={Object.fromEntries(
              (usuario?.escopos ?? []).filter((e) => e.disciplina_id && e.disciplina_nome).map((e) => [e.disciplina_id, e.disciplina_nome]),
            )}
          />
        </div>
      </form>
    </Modal>
  );
}

function RedefinirSenha({ usuario, aoFechar }: { usuario: Usuario; aoFechar: () => void }) {
  const [senha] = useState(gerarSenha);
  const [feito, setFeito] = useState(false);
  const [erro, setErro] = useState<unknown>(null);
  const [enviando, setEnviando] = useState(false);
  async function confirmar() {
    setEnviando(true);
    try {
      await usuarios.redefinirSenha(usuario.id, senha);
      setFeito(true);
    } catch (e) {
      setErro(e);
    } finally {
      setEnviando(false);
    }
  }
  return (
    <Modal
      titulo={`Redefinir senha de ${usuario.nome}`}
      aoFechar={aoFechar}
      rodape={
        feito ? (
          <Botao variante="primario" onClick={aoFechar}>
            Concluir
          </Botao>
        ) : (
          <>
            <Botao onClick={aoFechar}>Cancelar</Botao>
            <Botao variante="primario" carregando={enviando} onClick={confirmar}>
              Redefinir
            </Botao>
          </>
        )
      }
    >
      {Boolean(erro) && <CaixaErro erro={erro} className="mb-3" />}
      {feito ? (
        <div className="space-y-2 text-sm">
          <p>Senha provisória (mostrada só agora; repasse ao usuário por um canal seguro):</p>
          <p className="select-all rounded-lg bg-plano px-3 py-2 font-mono text-base">{senha}</p>
          <p className="text-tinta-2">Ele deverá trocá-la no próximo acesso. As sessões abertas dele foram encerradas.</p>
        </div>
      ) : (
        <p className="text-sm">Uma senha provisória será gerada; o usuário terá de trocá-la no próximo acesso e as sessões abertas dele serão encerradas.</p>
      )}
    </Modal>
  );
}

// ------------------------------------------------------------------ página
export function Usuarios() {
  const eu = useUsuario();
  const avisos = useNotificacoes();
  const lista = useRecurso((s) => usuarios.listar({ sinal: s }), []);
  const [editando, setEditando] = useState<Usuario | "novo" | null>(null);
  const [senhaDe, setSenhaDe] = useState<Usuario | null>(null);
  const [criado, setCriado] = useState<{ usuario: Usuario; senha: string } | null>(null);

  return (
    <>
      <CabecalhoPagina
        titulo="Usuários"
        subtitulo="Perfis: gestão (tudo), coordenação (cursos/turmas vinculados) e professor (turmas e disciplinas que leciona)."
        acoes={
          <Botao variante="primario" icone={Plus} onClick={() => setEditando("novo")}>
            Novo usuário
          </Botao>
        }
      />
      {criado && (
        <Aviso className="mb-4">
          Usuário <strong>{criado.usuario.email}</strong> criado. Senha inicial (mostrada só agora):{" "}
          <code className="select-all rounded bg-white px-1.5 py-0.5">{criado.senha}</code>{" "}
          <button type="button" className="ml-2 underline" onClick={() => setCriado(null)}>
            Ocultar
          </button>
        </Aviso>
      )}
      {lista.erro && <CaixaErro erro={lista.erro} aoTentar={lista.recarregar} className="mb-4" />}
      {lista.carregando && !lista.dados && <Carregando />}
      {lista.dados && (
        <Cartao semPadding>
          {lista.dados.length === 0 ? (
            <Vazio icone={UserCog} titulo="Nenhum usuário" />
          ) : (
            <div className="relative overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="text-left text-xs text-tinta-2">
                  <tr className="border-b border-grade">
                    <th className="px-4 py-2 font-medium">Usuário</th>
                    <th className="px-2 py-2 font-medium">Perfil</th>
                    <th className="px-2 py-2 font-medium">Vínculos</th>
                    <th className="px-2 py-2 font-medium">Último acesso</th>
                    <th className="px-4 py-2" />
                  </tr>
                </thead>
                <tbody>
                  {lista.dados.map((u) => (
                    <tr key={u.id} className="border-b border-grade last:border-0">
                      <td className="px-4 py-2.5">
                        <p className="font-medium">
                          {u.nome} {u.id === eu.id && <span className="text-xs text-tinta-2">(você)</span>}
                        </p>
                        <p className="text-xs text-tinta-2">{u.email}</p>
                      </td>
                      <td className="px-2 py-2.5">
                        <div className="flex flex-wrap gap-1">
                          <Etiqueta tom="marca">{ROTULO_PERFIL[u.perfil]}</Etiqueta>
                          {!u.is_active && <Etiqueta tom="critico">Inativo</Etiqueta>}
                          {u.deve_trocar_senha && <Etiqueta tom="alerta">Troca de senha pendente</Etiqueta>}
                        </div>
                      </td>
                      <td className="max-w-sm px-2 py-2.5 text-xs text-tinta-2">{rotuloEscopos(u)}</td>
                      <td className="px-2 py-2.5 text-xs tabular text-tinta-2">{dataHora(u.ultimo_login_em)}</td>
                      <td className="space-x-1 whitespace-nowrap px-4 py-2.5 text-right">
                        <Botao tamanho="sm" variante="fantasma" icone={Pencil} onClick={() => setEditando(u)}>
                          Editar
                        </Botao>
                        <Botao tamanho="sm" variante="fantasma" icone={KeyRound} onClick={() => setSenhaDe(u)} disabled={u.id === eu.id} title={u.id === eu.id ? "Use 'Trocar senha' no menu" : undefined}>
                          Senha
                        </Botao>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Cartao>
      )}
      {editando && (
        <FormUsuario
          usuario={editando === "novo" ? undefined : editando}
          aoFechar={() => setEditando(null)}
          aoSalvar={(u, senha) => {
            lista.definir((l) => (l?.some((x) => x.id === u.id) ? l.map((x) => (x.id === u.id ? u : x)) : [...(l ?? []), u]));
            if (senha) setCriado({ usuario: u, senha });
            avisos.sucesso(editando === "novo" ? "Usuário criado." : "Usuário atualizado.");
            setEditando(null);
          }}
        />
      )}
      {senhaDe && (
        <RedefinirSenha
          usuario={senhaDe}
          aoFechar={() => {
            setSenhaDe(null);
            lista.recarregar();
          }}
        />
      )}
    </>
  );
}
