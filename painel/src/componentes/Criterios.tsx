import { useState, type FormEvent } from "react";

import { PARAMETROS_PADRAO, criarParametros } from "../analise/motor";
import { useSessao } from "../estado/Sessao";
import { Botao, Campo, CaixaErro, Entrada, Modal } from "./ui";

/** Critérios da escola (média e frequência mínimas). Valem só nesta aba, enquanto ela estiver aberta. */
export function Criterios({ aoFechar }: { aoFechar: () => void }) {
  const { criterios, definirCriterios } = useSessao();
  const [media, setMedia] = useState(String(criterios.mediaMinima).replace(".", ","));
  const [frequencia, setFrequencia] = useState(String(criterios.frequenciaMinima).replace(".", ","));
  const [alerta, setAlerta] = useState(String(criterios.frequenciaAlerta).replace(".", ","));
  const [erro, setErro] = useState<string | null>(null);

  const numero = (texto: string) => Number(texto.trim().replace(",", "."));

  function salvar(e: FormEvent) {
    e.preventDefault();
    const valores = { mediaMinima: numero(media), frequenciaMinima: numero(frequencia), frequenciaAlerta: numero(alerta) };
    if (Object.values(valores).some((v) => !Number.isFinite(v))) {
      setErro("Preencha os três campos com números.");
      return;
    }
    try {
      criarParametros({ ...criterios, ...valores });
    } catch (err) {
      setErro(err instanceof Error ? err.message : "Valores inválidos.");
      return;
    }
    definirCriterios(valores);
    aoFechar();
  }

  function restaurar() {
    setMedia(String(PARAMETROS_PADRAO.mediaMinima).replace(".", ","));
    setFrequencia(String(PARAMETROS_PADRAO.frequenciaMinima));
    setAlerta(String(PARAMETROS_PADRAO.frequenciaAlerta));
    setErro(null);
  }

  return (
    <Modal
      titulo="Critérios da escola"
      aoFechar={aoFechar}
      rodape={
        <>
          <Botao variante="fantasma" onClick={restaurar}>
            Restaurar padrão
          </Botao>
          <Botao variante="secundario" onClick={aoFechar}>
            Cancelar
          </Botao>
          <Botao variante="primario" type="submit" form="form-criterios">
            Aplicar
          </Botao>
        </>
      }
    >
      <form id="form-criterios" onSubmit={salvar} className="flex flex-col gap-4" noValidate>
        <p className="text-sm text-tinta-2">
          Os grupos, cores e textos são recalculados na hora. Os critérios valem só enquanto esta aba estiver aberta.
        </p>
        <Campo rotulo="Média mínima para aprovação" dica="De 0 a 10. Padrão: 6,0.">
          {(p) => <Entrada {...p} inputMode="decimal" value={media} onChange={(e) => setMedia(e.target.value)} className="w-28" />}
        </Campo>
        <Campo rotulo="Frequência mínima (%)" dica="Abaixo dela, reprova por falta. Padrão: 75%.">
          {(p) => <Entrada {...p} inputMode="decimal" value={frequencia} onChange={(e) => setFrequencia(e.target.value)} className="w-28" />}
        </Campo>
        <Campo rotulo="Frequência de alerta (%)" dica="Entre a mínima e este valor, o estudante fica em atenção. Padrão: 80%.">
          {(p) => <Entrada {...p} inputMode="decimal" value={alerta} onChange={(e) => setAlerta(e.target.value)} className="w-28" />}
        </Campo>
        {erro && <CaixaErro erro={erro} />}
      </form>
    </Modal>
  );
}
