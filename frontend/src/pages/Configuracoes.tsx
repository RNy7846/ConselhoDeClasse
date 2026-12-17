import { Save } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";

import { ErroApi } from "../api/cliente";
import { configuracao } from "../api/endpoints";
import type { Configuracao, RegimeLetivo } from "../api/tipos";
import { useAplicacao } from "../app/Contexto";
import { useSessao } from "../auth/Sessao";
import { useNotificacoes } from "../components/Notificacoes";
import { Aviso, Botao, CabecalhoPagina, CaixaErro, Campo, Carregando, Cartao, Entrada, Selecao } from "../components/ui";
import { dataHora } from "../lib/formato";
import { useRecurso } from "../lib/useRecurso";

const PERIODOS: Record<RegimeLetivo, number> = { bimestral: 4, trimestral: 3, semestral: 2 };

type CampoNumerico = Exclude<keyof Configuracao, "nome_instituicao" | "sige_base_url" | "regime_letivo" | "persistida" | "atualizado_em">;

const CAMPOS: { chave: CampoNumerico; rotulo: string; dica: string; passo: string; min: number; max: number }[] = [
  { chave: "ano_letivo_atual", rotulo: "Ano letivo atual", dica: "Ano padrão do painel e das sincronizações.", passo: "1", min: 2000, max: 2100 },
  { chave: "media_minima", rotulo: "Média mínima", dica: "Escala de 0 a 10.", passo: "0.1", min: 0, max: 10 },
  { chave: "frequencia_minima", rotulo: "Frequência mínima (%)", dica: "Abaixo disso: reprovação por falta.", passo: "1", min: 1, max: 100 },
  { chave: "frequencia_alerta", rotulo: "Alerta de frequência (%)", dica: "Abaixo disso: semáforo amarelo.", passo: "1", min: 1, max: 100 },
  { chave: "queda_brusca_limiar", rotulo: "Queda brusca (pontos)", dica: "Queda da nota frente à média dos períodos anteriores.", passo: "0.1", min: 0.1, max: 10 },
  { chave: "salto_faltas_pp", rotulo: "Salto de faltas (p.p.)", dica: "Aumento do % de faltas em relação ao período anterior.", passo: "1", min: 1, max: 100 },
  { chave: "media_minima_final", rotulo: "Mínima após prova final", dica: "Média ponderada exigida com a prova final.", passo: "0.1", min: 0, max: 10 },
  { chave: "peso_media_anual", rotulo: "Peso da média anual", dica: "Entre 0 e 1 (ex.: 0,6 = 60% média anual + 40% prova).", passo: "0.05", min: 0.05, max: 0.95 },
];

export function Configuracoes() {
  const { tem } = useSessao();
  const { dadosAtualizados } = useAplicacao();
  const avisos = useNotificacoes();
  const editavel = tem("gestao");
  const atual = useRecurso((s) => configuracao.obter({ sinal: s }), []);
  const [form, setForm] = useState<Configuracao | null>(null);
  const [erro, setErro] = useState<unknown>(null);
  const [salvando, setSalvando] = useState(false);

  useEffect(() => {
    if (atual.dados) setForm(atual.dados);
  }, [atual.dados]);

  async function salvar(e: FormEvent) {
    e.preventDefault();
    if (!form) return;
    setErro(null);
    setSalvando(true);
    try {
      const { persistida: _p, atualizado_em: _a, ...dados } = form;
      const salvo = await configuracao.salvar({
        ...dados,
        nome_instituicao: dados.nome_instituicao?.trim() || null,
        sige_base_url: dados.sige_base_url?.trim() || null,
      });
      atual.definir(() => salvo);
      dadosAtualizados();
      avisos.sucesso("Parâmetros salvos. Os painéis já usam os novos limites.");
    } catch (err) {
      setErro(err);
    } finally {
      setSalvando(false);
    }
  }

  if (atual.erro) return <CaixaErro erro={atual.erro} aoTentar={atual.recarregar} />;
  if (!form) return <Carregando />;
  const campoErro = (c: string) => (erro instanceof ErroApi ? erro.doCampo(c) : undefined);

  return (
    <>
      <CabecalhoPagina
        titulo="Parâmetros institucionais"
        subtitulo={
          form.persistida
            ? `Salvos no sistema${form.atualizado_em ? ` em ${dataHora(form.atualizado_em)}` : ""}.`
            : "Valores padrão do arquivo .env (ainda não salvos pelo painel)."
        }
      />
      {!editavel && <Aviso className="mb-4">Somente a gestão pode alterar estes parâmetros.</Aviso>}
      <form onSubmit={salvar} className="space-y-5">
        {Boolean(erro) && <CaixaErro erro={erro} />}
        <Cartao titulo="Portal SIGE e calendário">
          <div className="grid gap-4 md:grid-cols-3">
            <Campo
              className="md:col-span-3"
              rotulo="Nome da instituição"
              erro={campoErro("nome_instituicao")}
              dica="Aparece no timbre dos documentos exportados (dossiê, ata, ficha e carta de convocação)."
            >
              {(p) => (
                <Entrada
                  {...p}
                  maxLength={200}
                  placeholder="Ex.: Escola Estadual de Ensino Médio …"
                  value={form.nome_instituicao ?? ""}
                  disabled={!editavel}
                  onChange={(e) => setForm({ ...form, nome_instituicao: e.target.value })}
                />
              )}
            </Campo>
            <Campo className="md:col-span-3" rotulo="URL do SIGE" erro={campoErro("sige_base_url")} dica="Usada pelo coletor real (modo playwright).">
              {(p) => (
                <Entrada
                  {...p}
                  type="url"
                  placeholder="https://sige.exemplo.gov.br"
                  value={form.sige_base_url ?? ""}
                  disabled={!editavel}
                  onChange={(e) => setForm({ ...form, sige_base_url: e.target.value })}
                />
              )}
            </Campo>
            <Campo rotulo="Regime letivo">
              {(p) => (
                <Selecao
                  {...p}
                  value={form.regime_letivo}
                  disabled={!editavel}
                  onChange={(e) => {
                    const regime = e.target.value as RegimeLetivo;
                    setForm({ ...form, regime_letivo: regime, numero_periodos: PERIODOS[regime] });
                  }}
                >
                  <option value="bimestral">Bimestral (4 períodos)</option>
                  <option value="trimestral">Trimestral (3 períodos)</option>
                  <option value="semestral">Semestral (2 períodos)</option>
                </Selecao>
              )}
            </Campo>
          </div>
        </Cartao>
        <Cartao titulo="Critérios de aprovação e alertas">
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
            {CAMPOS.map((c) => (
              <Campo key={c.chave} rotulo={c.rotulo} dica={c.dica} erro={campoErro(c.chave)}>
                {(p) => (
                  <Entrada
                    {...p}
                    type="number"
                    step={c.passo}
                    min={c.min}
                    max={c.max}
                    value={Number.isNaN(form[c.chave]) ? "" : form[c.chave]}
                    disabled={!editavel}
                    onChange={(e) => setForm({ ...form, [c.chave]: e.target.valueAsNumber })}
                    className="tabular"
                  />
                )}
              </Campo>
            ))}
          </div>
        </Cartao>
        {editavel && (
          <div className="flex justify-end">
            <Botao type="submit" variante="primario" icone={Save} carregando={salvando}>
              Salvar parâmetros
            </Botao>
          </div>
        )}
      </form>
    </>
  );
}
