import { Calculator, RotateCcw } from "lucide-react";
import { useEffect, useState } from "react";

import { painel } from "../api/endpoints";
import type { DisciplinaFicha, Parametros, Simulacao, SituacaoSimulacao } from "../api/tipos";
import { nota, ROTULO_SIMULACAO } from "../lib/formato";
import { Botao, CaixaErro, Etiqueta, cx } from "./ui";

const TOM: Record<SituacaoSimulacao, "bom" | "marca" | "alerta" | "critico"> = {
  aprovado: "bom",
  possivel: "marca",
  depende_da_final: "alerta",
  reprovado: "critico",
};

export function ResultadoSimulacao({ sim, parametros }: { sim: Simulacao; parametros: Parametros }) {
  return (
    <div className="space-y-2 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <Etiqueta tom={TOM[sim.situacao]}>{ROTULO_SIMULACAO[sim.situacao]}</Etiqueta>
        <span className="font-medium">{sim.mensagem}</span>
      </div>
      <dl className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <div className="rounded-lg bg-plano px-3 py-2">
          <dt className="text-xs text-tinta-2">Média atual</dt>
          <dd className="text-lg font-semibold tabular">{nota(sim.media_atual)}</dd>
        </div>
        <div className="rounded-lg bg-plano px-3 py-2">
          <dt className="text-xs text-tinta-2">Precisa por período restante</dt>
          <dd className="text-lg font-semibold tabular">{nota(sim.nota_necessaria_restantes)}</dd>
        </div>
        <div className="rounded-lg bg-plano px-3 py-2">
          <dt className="text-xs text-tinta-2">Média projetada</dt>
          <dd className="text-lg font-semibold tabular">{nota(sim.media_projetada)}</dd>
        </div>
        <div className="rounded-lg bg-plano px-3 py-2">
          <dt className="text-xs text-tinta-2">Precisa na prova final</dt>
          <dd className="text-lg font-semibold tabular">{nota(sim.nota_necessaria_final)}</dd>
        </div>
      </dl>
      {sim.detalhes.length > 0 && (
        <ul className="list-disc space-y-0.5 pl-5 text-tinta-2">
          {sim.detalhes.map((d) => (
            <li key={d}>{d}</li>
          ))}
        </ul>
      )}
      <p className="text-xs text-tinta-2">
        Média mínima {nota(parametros.media_minima)}; prova final: {Math.round(parametros.peso_media_anual * 100)}% média anual +{" "}
        {Math.round((1 - parametros.peso_media_anual) * 100)}% prova ≥ {nota(parametros.media_minima_final)}.
      </p>
    </div>
  );
}

/** "Quanto falta para passar?": hipóteses de nota nos períodos ainda sem lançamento. */
export function Simulador({
  disciplina,
  alunoId,
  turmaId,
  parametros,
}: {
  disciplina: DisciplinaFicha;
  alunoId: number;
  turmaId: number;
  parametros: Parametros;
}) {
  const restantes = disciplina.simulacao.periodos_restantes;
  const [hipoteses, setHipoteses] = useState<Record<number, string>>({});
  const [resultado, setResultado] = useState<Simulacao>(disciplina.simulacao);
  const [erro, setErro] = useState<unknown>(null);
  const [calculando, setCalculando] = useState(false);

  useEffect(() => {
    setHipoteses({});
    setResultado(disciplina.simulacao);
    setErro(null);
  }, [disciplina]);

  const valores = Object.entries(hipoteses).filter(([, v]) => v.trim() !== "");
  const invalidos = valores.filter(([, v]) => {
    const n = Number(v.replace(",", "."));
    return Number.isNaN(n) || n < 0 || n > 10;
  });

  async function simular() {
    setErro(null);
    setCalculando(true);
    try {
      const notas = Object.fromEntries(valores.map(([p, v]) => [p, Number(v.replace(",", "."))]));
      setResultado(
        await painel.simular({ aluno_id: alunoId, turma_id: turmaId, disciplina_id: disciplina.disciplina_id, notas_hipoteticas: notas }),
      );
    } catch (e) {
      setErro(e);
    } finally {
      setCalculando(false);
    }
  }

  return (
    <div className="space-y-4">
      {restantes.length > 0 ? (
        <div className="flex flex-wrap items-end gap-3">
          {restantes.map((p) => {
            const invalido = invalidos.some(([chave]) => Number(chave) === p);
            return (
              <label key={p} className="flex flex-col gap-1 text-xs font-medium text-tinta-2">
                Nota hipotética no {p}º período
                <input
                  inputMode="decimal"
                  placeholder="0 a 10"
                  value={hipoteses[p] ?? ""}
                  onChange={(e) => setHipoteses((h) => ({ ...h, [p]: e.target.value }))}
                  aria-invalid={invalido}
                  className={cx(
                    "h-9 w-32 rounded-lg border px-3 text-sm text-tinta tabular focus:outline-none focus:ring-2 focus:ring-marca-500/20",
                    invalido ? "border-critico" : "border-borda focus:border-marca-500",
                  )}
                />
              </label>
            );
          })}
          <Botao icone={Calculator} variante="primario" tamanho="sm" className="h-9" onClick={simular} carregando={calculando} disabled={invalidos.length > 0}>
            Simular
          </Botao>
          {valores.length > 0 && (
            <Botao
              icone={RotateCcw}
              tamanho="sm"
              variante="fantasma"
              className="h-9"
              onClick={() => {
                setHipoteses({});
                setResultado(disciplina.simulacao);
              }}
            >
              Limpar
            </Botao>
          )}
        </div>
      ) : (
        <p className="text-sm text-tinta-2">Todos os períodos já têm nota lançada: o resultado abaixo considera só a prova final.</p>
      )}
      {invalidos.length > 0 && <p className="text-xs text-critico-texto">Use notas entre 0 e 10.</p>}
      {Boolean(erro) && <CaixaErro erro={erro} />}
      <ResultadoSimulacao sim={resultado} parametros={parametros} />
    </div>
  );
}
