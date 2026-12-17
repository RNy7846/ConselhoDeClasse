// Carta de convocação dos responsáveis (PDF). Só gestão e coordenação: a carta usa o nome do
// responsável, dado que a API nem envia aos professores.

import { Mail } from "lucide-react";
import { useId, useRef, useState, type FormEvent } from "react";
import { ErroApi } from "../api/cliente";
import { exportacoes } from "../api/endpoints";
import type { FichaAluno } from "../api/tipos";
import { useUsuario } from "../auth/Sessao";
import { hojeIso, nota, pct } from "../lib/formato";
import { useNotificacoes } from "./Notificacoes";
import { AreaTexto, Aviso, Botao, CaixaErro, Campo, Entrada, Modal } from "./ui";

const LIMITE_MENSAGEM = 600;

/** Prévia dos assuntos que o backend coloca na carta (mesmas regras, em linguagem para a família). */
function assuntosPrevistos(f: FichaAluno): string[] {
  const p = f.parametros;
  const itens: string[] = [];
  const freq = f.resumo.frequencia_geral;
  if (freq !== null && freq < p.frequencia_alerta) itens.push(`Frequência geral de ${pct(freq)}`);
  for (const d of f.disciplinas) {
    if (d.resumo.media !== null && d.resumo.media < p.media_minima) itens.push(`${d.nome}: média ${nota(d.resumo.media)}`);
    const restantes = d.resumo.faltas_restantes;
    if (restantes !== null && restantes <= 2) {
      itens.push(restantes < 0 ? `${d.nome}: limite de faltas ultrapassado` : `${d.nome}: ${restantes} falta(s) até o limite`);
    }
  }
  return itens;
}

export function ModalConvocacao({ ficha, aoFechar }: { ficha: FichaAluno; aoFechar: () => void }) {
  const usuario = useUsuario();
  const avisos = useNotificacoes();
  const [dataReuniao, setDataReuniao] = useState("");
  const [horario, setHorario] = useState("14:00");
  const [local, setLocal] = useState("Sala da coordenação pedagógica");
  const [assinatura, setAssinatura] = useState(usuario.nome);
  const [cargo, setCargo] = useState(usuario.perfil === "gestao" ? "Gestão escolar" : "Coordenação pedagógica");
  const [mensagem, setMensagem] = useState("");
  const [incluirPontos, setIncluirPontos] = useState(true);
  const [erro, setErro] = useState<unknown>(null);
  const [tentou, setTentou] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const formulario = useRef<HTMLFormElement>(null);
  const idDicaPontos = useId();

  const assuntos = assuntosPrevistos(ficha);
  const hoje = hojeIso();
  const erroApi = erro instanceof ErroApi && erro.status === 422 ? erro : null;
  const erroLocal = {
    data: !dataReuniao ? "Informe a data da reunião." : dataReuniao < hoje ? "A data não pode estar no passado." : undefined,
    horario: !/^([01]\d|2[0-3]):[0-5]\d$/.test(horario) ? "Informe o horário (HH:MM)." : undefined,
    local: local.trim().length < 2 ? "Informe o local." : undefined,
    assinatura: assinatura.trim().length < 2 ? "Informe quem assina." : undefined,
    cargo: cargo.trim().length < 2 ? "Informe o cargo." : undefined,
  };
  const mensagemDe = (campo: keyof typeof erroLocal) => (tentou ? erroLocal[campo] : undefined) ?? erroApi?.doCampo(campo);
  const valido = Object.values(erroLocal).every((m) => !m);

  // Leva o foco ao primeiro campo marcado como inválido depois da nova renderização,
  // para quem usa teclado ou leitor de tela ouvir o erro sem procurar por ele.
  function focarPrimeiroErro() {
    requestAnimationFrame(() => formulario.current?.querySelector<HTMLElement>("[aria-invalid='true']")?.focus());
  }

  async function gerar(e: FormEvent) {
    e.preventDefault();
    setTentou(true);
    if (!valido) {
      focarPrimeiroErro();
      return;
    }
    setErro(null);
    setEnviando(true);
    try {
      const nome = await exportacoes.convocacao(ficha.aluno.id, {
        turma_id: ficha.turma.id,
        data: dataReuniao,
        horario,
        local: local.trim(),
        assinatura: assinatura.trim(),
        cargo: cargo.trim(),
        mensagem: mensagem.trim() || null,
        incluir_pontos: incluirPontos,
      });
      avisos.sucesso(`Download iniciado: ${nome}`);
      aoFechar();
    } catch (err) {
      setErro(err);
      if (err instanceof ErroApi && err.status === 422) focarPrimeiroErro();
    } finally {
      setEnviando(false);
    }
  }

  return (
    <Modal
      titulo="Carta de convocação dos responsáveis"
      aoFechar={aoFechar}
      largura="max-w-xl"
      fecharDesabilitado={enviando}
      rodape={
        <>
          <Botao onClick={aoFechar} disabled={enviando}>
            Cancelar
          </Botao>
          <Botao type="submit" form="form-convocacao" variante="primario" icone={Mail} carregando={enviando}>
            Gerar carta em PDF
          </Botao>
        </>
      }
    >
      <form ref={formulario} id="form-convocacao" onSubmit={gerar} noValidate className="space-y-4">
        <p className="text-sm text-tinta-2">
          Para os responsáveis por <strong className="text-tinta">{ficha.aluno.nome}</strong> ({ficha.turma.nome})
          {ficha.aluno.responsavel_nome ? (
            <>
              , endereçada a <strong className="text-tinta">{ficha.aluno.responsavel_nome}</strong>.
            </>
          ) : (
            "."
          )}
        </p>
        {!ficha.aluno.responsavel_nome && (
          <Aviso tom="alerta">O SIGE não informa o responsável deste estudante: a carta sairá como “Prezado(a) responsável”.</Aviso>
        )}
        {Boolean(erro) && !erroApi && <CaixaErro erro={erro} />}

        <div className="grid gap-4 sm:grid-cols-[1fr_9rem]">
          <Campo rotulo="Data da reunião" erro={mensagemDe("data")}>
            {(p) => <Entrada {...p} type="date" min={hoje} value={dataReuniao} onChange={(e) => setDataReuniao(e.target.value)} required />}
          </Campo>
          <Campo rotulo="Horário" erro={mensagemDe("horario")}>
            {(p) => <Entrada {...p} type="time" value={horario} onChange={(e) => setHorario(e.target.value)} required />}
          </Campo>
        </div>
        <Campo rotulo="Local" erro={mensagemDe("local")}>
          {(p) => <Entrada {...p} value={local} maxLength={120} onChange={(e) => setLocal(e.target.value)} required />}
        </Campo>
        <div className="grid gap-4 sm:grid-cols-2">
          <Campo rotulo="Assinatura" erro={mensagemDe("assinatura")}>
            {(p) => <Entrada {...p} value={assinatura} maxLength={120} onChange={(e) => setAssinatura(e.target.value)} required />}
          </Campo>
          <Campo rotulo="Cargo" erro={mensagemDe("cargo")}>
            {(p) => <Entrada {...p} value={cargo} maxLength={80} onChange={(e) => setCargo(e.target.value)} required />}
          </Campo>
        </div>
        <Campo
          rotulo="Mensagem adicional"
          erro={erroApi?.doCampo("mensagem")}
          dica={`Opcional. ${mensagem.length}/${LIMITE_MENSAGEM} caracteres.`}
        >
          {(p) => (
            <AreaTexto
              {...p}
              value={mensagem}
              maxLength={LIMITE_MENSAGEM}
              placeholder="Ex.: Traga, se possível, o boletim impresso."
              onChange={(e) => setMensagem(e.target.value)}
            />
          )}
        </Campo>

        <fieldset className="rounded-lg border border-grade p-3">
          <label className="flex items-start gap-2 text-sm text-tinta">
            <input
              type="checkbox"
              className="mt-0.5 size-4 accent-marca-600"
              checked={incluirPontos}
              onChange={(e) => setIncluirPontos(e.target.checked)}
              aria-describedby={idDicaPontos}
            />
            Listar os assuntos a tratar
          </label>
          <p id={idDicaPontos} className="ml-6 text-xs text-tinta-2">
            Médias abaixo da mínima e alertas de frequência/faltas, sem termos técnicos do painel.
          </p>
          {incluirPontos &&
            (assuntos.length ? (
              <ul className="mt-2 ml-6 list-disc space-y-0.5 text-xs text-tinta-2">
                {assuntos.slice(0, 8).map((a) => (
                  <li key={a}>{a}</li>
                ))}
                {assuntos.length > 8 && <li>e outros {assuntos.length - 8} ponto(s)</li>}
              </ul>
            ) : (
              <p className="mt-2 ml-6 text-xs text-tinta-2">Nenhum ponto crítico no momento: a carta sairá sem a lista.</p>
            ))}
        </fieldset>
        <p className="text-xs text-tinta-2">
          A geração da carta fica registrada na auditoria (quem gerou e quando, sem o conteúdo da carta).
        </p>
      </form>
    </Modal>
  );
}
