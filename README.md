# SIGE Conselho

Plataforma de apoio aos Conselhos de Classe e à coordenação pedagógica: sincroniza notas e
faltas do portal SIGE, mantém histórico por snapshots e oferece painéis analíticos e um modo
"Telão" para conduzir a reunião do conselho.

O repositório tem duas partes:

- **Plataforma da escola** (`backend/` e `frontend/`): FastAPI com banco de snapshots,
  coletor do SIGE (Playwright, com um coletor de exemplo para testes), login com perfis de
  gestão, coordenação e professor, motor analítico, Modo Telão/Ata Viva e exportações em PDF,
  Excel e CSV com auditoria LGPD.
- **[Painel Pedagógico](#painel-pedagógico-github-pages)** (`painel/` e `intermediario/`):
  site estático, publicável no GitHub Pages, em que a pessoa entra com a própria conta do SIGE
  e vê relatórios por turma e por estudante sem nada ser gravado.

### Próximos passos

- Ler a frequência. O Mapa de Notas do SIGE não traz faltas nem aulas dadas, então hoje o
  painel mostra só as notas e a frequência fica em branco; falta achar o relatório do
  Acadêmico que tenha as faltas por disciplina.

## Painel Pedagógico (GitHub Pages)

Site estático em `painel/` (React + TypeScript + Vite + Tailwind + Recharts), independente do
backend. **Guia completo de publicação: [PUBLICAR.md](PUBLICAR.md).** Proteções, configurações
da conta e riscos residuais: **[SEGURANCA.md](SEGURANCA.md)**.

```
Navegador (GitHub Pages)  ──►  intermediario/ (Cloudflare Worker)  ──►  sige.seduc.ce.gov.br
```

- **Entrada:** login com usuário e senha do SIGE (Estado ou Município), modo de exemplo com seis
  turmas fictícias ou abertura de um JSON baixado antes. Aviso claro de que não é o SIGE oficial.
- **Leitura das notas:** logo depois do login o painel baixa, pelo intermediário, o relatório do
  Mapa de Notas (planilha .xls) de cada turma e de cada período já iniciado, lê as notas no
  próprio navegador e mostra cada turma assim que fica pronta. Há uma pausa entre os pedidos,
  então a leitura leva alguns minutos; sair no meio cancela o que falta.
- **Retrato da turma:** narrativa, grupos ("Precisa de apoio", "Em atenção", "No caminho certo")
  com o motivo de cada estudante, ranking da pior para a melhor situação, disciplinas com
  dificuldade coletiva, evolução de média e frequência, quem caiu ou melhorou, limite de faltas,
  quadro de médias.
- **Ranking da escola:** todos os estudantes de todas as turmas, da pior para a melhor situação.
  A ordem segue o grupo e, dentro dele, frequência geral abaixo da mínima, número de disciplinas
  críticas, número de disciplinas no limite, média geral e frequência geral. Serve para priorizar
  o acompanhamento e não deve ser mostrado aos estudantes.
- **Como se saiu (por estudante):** narrativa, boletim com cores em relação à média mínima,
  evolução comparada com a turma, quanto precisa nos próximos períodos, pontos fortes, pontos
  de atenção e sugestões.
- **Impressão:** retrato da turma, um estudante ou todos os relatórios da turma (um por folha),
  pelo "Imprimir ou salvar em PDF" do navegador.
- **Privacidade e segurança no navegador:** senha usada só no login e descartada; dados só na
  memória da aba (somem ao sair, recarregar, deixar a página ou após 30 min sem uso, medidos pelo
  relógio); CSP rígida com Trusted Types; o painel não abre dentro de outra página; pausa
  obrigatória após 3 senhas erradas; nada de cookies, `localStorage` ou serviços de terceiros.
- **Intermediário (`intermediario/worker.js`):** só aceita a origem do site e pedidos JSON, só
  repassa para o SIGE, só lê páginas (formulário apenas o de login; ações como "excluir" são
  bloqueadas), limita tentativas de login e pedidos por IP, não grava nem registra nada.
  `servidor-local.mjs` roda o mesmo código num computador da escola, caso o firewall do SIGE
  bloqueie a nuvem, com proteção contra DNS rebinding.
- **Publicação:** `.github/workflows/pages.yml` recusa publicar se houver dados reais ou
  segredos versionados, confere assinaturas e vulnerabilidades das dependências, roda os testes,
  confere o site gerado e publica no Pages, com ações fixadas por commit. `codeql.yml` analisa
  o código e o Dependabot propõe atualizações.

```powershell
cd painel
npm install
npm run dev          # http://localhost:5173 (o modo de exemplo funciona sem intermediário)
```

| Comando (em `painel/`) | O que faz |
|---------|-----------|
| `npm test` | motor analítico portado do backend, textos pedagógicos, validação do JSON, login e páginas do SIGE, proteções de segurança |
| `npm run typecheck` | TypeScript estrito |
| `npm run build` | site em `painel/dist/` (com CSP e Trusted Types) |

Para testar o login localmente, rode o intermediário em outro terminal (`cd intermediario`,
`npm run local`) e crie `painel/.env.local` com `VITE_INTERMEDIARIO_URL=http://localhost:8787`.

## Backend: primeiros passos (Windows / PowerShell)

```powershell
cd backend
py -3.12 -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements-dev.txt
Copy-Item .env.example .env        # ajuste os valores
alembic upgrade head               # cria o banco em backend/data/
python -m app.cli.seed             # cria configuração + usuário admin (perfil gestao)
pytest                             # suíte de testes
uvicorn app.main:app --reload      # API em http://127.0.0.1:8000/api/docs
```

Use **um único processo** do uvicorn (sem `--workers`): a fila de sincronização e o
progresso ao vivo ficam em memória.

## Frontend: primeiros passos

Requer Node.js 20+ (testado com o Node.js LTS instalado via `winget install OpenJS.NodeJS.LTS`).
Com o backend rodando na porta 8000, em outro terminal:

```powershell
cd frontend
npm install
npm run dev          # http://localhost:5173  (use "localhost", não 127.0.0.1)
```

Em desenvolvimento o Vite encaminha `/api` para `http://127.0.0.1:8000` (mesma origem, sem
CORS, e o stream SSE da sincronização passa direto). Para outro endereço do backend, defina
`VITE_BACKEND_URL` em `frontend/.env.local`.

| Comando | O que faz |
|---------|-----------|
| `npm run typecheck` | TypeScript estrito (`noUncheckedIndexedAccess`, sem `any` implícito) |
| `npm test` | testes unitários (Vitest): parser SSE, formatação pt-BR, escalas de cor, nome dos downloads |
| `npm run build` | build de produção em `frontend/dist/` |

**Telas:** Visão geral (KPIs, mapa de calor turma × disciplina, situação por turma, alunos
prioritários, quedas bruscas) · Turma (tabela ordenável com semáforo por disciplina, dispersão
faltas × notas, ranking de disciplinas críticas, quedas) · Ficha do aluno (evolução por período,
pontos de atenção, lançamentos, simulador "quanto falta para passar", histórico de
encaminhamentos) · Conselhos de Classe · **Modo Telão** · Central de relatórios
(acompanhamento de encaminhamentos) · Sincronizações · Usuários · Parâmetros · Auditoria LGPD.
Os botões de exportação ficam na turma, na ficha do aluno, na lista de conselhos, no Telão e na
Central de relatórios (veja [Exportações](#exportações-pdf-excel-e-csv)).

**Modo Telão** (`/conselhos/{id}/telao`): tema escuro de alto contraste para projeção; pauta
por maior risco, chamada ou nome; `←`/`→` (ou PageUp/PageDown) trocam de aluno, `Home`/`End`
vão ao primeiro/último, `F` alterna tela cheia. Painel lateral com **Ata Viva** (encaminhamentos
com tipo, responsável, prazo e status), **Memória do Conselho Anterior** (antes × agora e
avaliação de eficácia do que foi combinado) e **Ata geral** (observações da turma). Ao concluir
o conselho, a pauta passa a mostrar os dados congelados na data da reunião; ele pode ser reaberto.

**Segurança no navegador:** o token JWT fica em `sessionStorage` (some ao fechar a aba); a
senha do SIGE digitada no modal de sincronização é limpa do estado antes do envio e nunca é
gravada no navegador. Professores veem só as turmas/disciplinas vinculadas e acessam o Telão em
modo leitura; o backend aplica o mesmo escopo em toda rota.

## API

| Recurso | Quem acessa |
|---------|-------------|
| `POST /api/auth/login`, `GET /api/auth/me`, `POST /api/auth/trocar-senha` | todos |
| `GET/POST/PATCH /api/usuarios`, `PUT .../escopos`, `POST .../redefinir-senha` | gestão |
| `GET /api/configuracao` (todos) · `PUT /api/configuracao` (gestão) | — |
| `GET /api/catalogo/{anos,cursos,periodos,turmas,disciplinas}` | todos, filtrado pelo escopo |
| `POST /api/sync`, `POST /api/sync/{id}/cancelar` | gestão |
| `GET /api/sync`, `GET /api/sync/{id}`, `GET /api/sync/{id}/stream` (SSE) | gestão e coordenação |
| `GET /api/sync/status` | todos |
| `GET /api/painel/visao-geral` · `GET /api/painel/turmas/{id}` · `GET /api/painel/alunos/{id}` · `POST /api/painel/simulador` | todos, filtrado pelo escopo |
| `GET /api/conselhos`, `GET /api/conselhos/{id}`, `.../pauta`, `.../memoria` | todos, filtrado pelo escopo |
| `POST/PATCH /api/conselhos`, `POST .../encaminhamentos`, `PATCH/DELETE /api/encaminhamentos/{id}` | gestão e coordenação da turma |
| `GET /api/encaminhamentos?status=&turma_id=&aluno_id=&ano_letivo=&apenas_vencidos=` | todos, filtrado pelo escopo |
| `GET /api/auditoria?acao=&usuario_email=&apenas_nominais=&limite=&deslocamento=` | gestão |
| `GET /api/exportacoes/turmas/{id}/dossie.pdf` · `.../planilha.{xlsx,csv}` (`?periodo=&recorte=`) | todos, filtrado pelo escopo |
| `GET /api/exportacoes/conselhos/{id}/ata.pdf` | todos, filtrado pelo escopo |
| `GET /api/exportacoes/alunos/{id}/ficha.pdf` (`?turma_id=&ano_letivo=`) | todos, filtrado pelo escopo |
| `POST /api/exportacoes/alunos/{id}/convocacao.pdf` | gestão e coordenação da turma |
| `GET /api/exportacoes/encaminhamentos.{xlsx,csv}` (mesmos filtros de `/api/encaminhamentos`) | todos, filtrado pelo escopo |

**Sincronização:** `POST /api/sync` com `{"tipo": "completa" | "incremental", "periodos": [..],
"turmas": [..], "credenciais": {"usuario", "senha"}}`. As credenciais do SIGE existem só em
memória durante o login do coletor e são descartadas em seguida (nunca vão para banco, log,
eventos ou auditoria). Uma coleta por vez; até `SYNC_MAX_FILA` aguardando; dados gravados numa
única transação ao final (cancelamento ou falha não deixam dados parciais).

**Coletor simulado (`SIGE_COLLECTOR_MODE=mock`, padrão):** 6 turmas, 25–30 alunos, 8 disciplinas,
perfis de risco plantados. Credenciais de teste: qualquer usuário/senha; usuário `captcha`
simula CAPTCHA, senha `errada` simula login inválido, usuário `expira` simula sessão expirada.

**Coletor real (`SIGE_COLLECTOR_MODE=playwright`):** requer `playwright install chromium` e o
mapeamento do portal em `backend/scraper/selectors.py`; siga o
[guia de inspeção com DevTools](#conectando-ao-sige-real-inspeção-com-devtools).

## Exportações (PDF, Excel e CSV)

| Documento | Onde fica o botão | Conteúdo |
|-----------|-------------------|----------|
| **Dossiê da turma** (PDF, paisagem) | Turma → Exportar | indicadores, alunos × disciplinas com situação, disciplinas críticas (gráfico + tabela), quedas bruscas |
| **Ata do conselho** (PDF) | Conselhos → PDF · Telão → Ata em PDF | o dossiê no período do conselho + observações gerais, encaminhamentos e linhas de assinatura; conselho concluído usa os dados congelados |
| **Ficha individual** (PDF) | Ficha do aluno → Ficha em PDF | resumo, pontos de atenção, evolução × média da turma, notas por período, faltas/limite, encaminhamentos |
| **Carta de convocação** (PDF) | Ficha do aluno → Convocar responsáveis | carta à família com data, horário, local, assuntos a tratar (opcional), mensagem e canhoto de ciência |
| **Planilha da turma** (Excel/CSV) | Turma → Exportar | uma linha por aluno: média, frequência, situação e colunas por disciplina; o Excel traz abas de disciplinas, quedas e "Sobre" |
| **Encaminhamentos** (Excel/CSV) | Central de relatórios → Exportar lista | os encaminhamentos filtrados na tela, com prazo, status e eficácia |

- **Mesmos dados e escopo da tela:** os documentos são montados pelas mesmas funções que
  alimentam o painel. O professor exporta só as suas turmas e disciplinas e não recebe o nome
  do responsável. A carta de convocação é exclusiva de gestão e coordenação.
- **Auditoria LGPD:** cada exportação concluída grava um evento `exportacao` com
  `contem_dados_nominais = true`: quem exportou, documento, formato, filtros, quantidade de
  linhas, IP e navegador. O conteúdo do documento não é gravado, nem o texto da carta ou o nome
  do responsável. Tentativas negadas (403/404) não geram arquivo nem evento. Consulte em
  *Auditoria*, filtrando por "Exportação".
- **Download seguro:** o arquivo vem com `Content-Disposition: attachment` e
  `Cache-Control: no-store`. O navegador baixa com o token no cabeçalho, nunca na URL, e nada
  fica salvo no armazenamento da página.
- **CSV:** separado por `;`, vírgula decimal e UTF-8 com BOM, para abrir com acentos no Excel em
  português. Textos que começam com `=`, `+`, `-` ou `@` ganham um apóstrofo na frente, e assim
  nenhum conteúdo digitado vira fórmula (proteção contra injeção de fórmulas, também no Excel).
- **Timbre:** o nome da escola sai de *Parâmetros → Nome da instituição*, ou de
  `NOME_INSTITUICAO` no `.env` enquanto os parâmetros não forem salvos pelo painel.
- **Acessibilidade e impressão:** a situação sempre aparece escrita (Risco alto / Atenção /
  Adequado). Na tabela de notas, os marcadores `!` e `*` repetem o que a cor de fundo indica, e o
  documento continua legível impresso em preto e branco.
- **Motor de PDF:** ReportLab, em Python puro, sem GTK nem navegador. As fontes padrão do PDF não
  têm alguns símbolos usados nas descrições automáticas, que saem trocados: `8,1 → 3,6` vira
  `8,1 para 3,6` e `≥` vira `>=`.

## Conectando ao SIGE real: inspeção com DevTools

O coletor real faz login com o Playwright (um Chromium automatizado) e, em seguida, lê os dados
com as mesmas requisições que o portal faz no seu navegador, reaproveitando os cookies da sessão.
**Tudo o que depende do portal fica em `backend/scraper/selectors.py`**; os valores que vêm no
arquivo são exemplos e precisam ser confirmados no seu SIGE.

> **Antes de começar:** use um usuário autorizado e confirme com a Secretaria/TI que a coleta
> automatizada é permitida. Faça os testes fora do horário de pico. As pausas entre requisições
> (`SIGE_REQUEST_DELAY_SECONDS`), as novas tentativas com espera crescente e o limite de uma
> sincronização por vez protegem o servidor; não os reduza.

### 1. Prepare o navegador automatizado

```powershell
cd backend
.\.venv\Scripts\Activate.ps1
python -m playwright install chromium   # baixa o Chromium do Playwright (~150 MB), uma única vez
```

### 2. Login (`SeletoresLogin`)

1. Abra a página de login do SIGE no Chrome ou Edge e pressione **F12**.
2. Na aba **Elements/Elementos**, use o seletor de elementos (ícone de seta, `Ctrl+Shift+C`) e
   clique no campo de usuário. Prefira atributos estáveis (`name`, `id`, `data-*`) a cadeias
   geradas como `div > div:nth-child(3) > input`. *Botão direito → Copy → Copy selector* ajuda
   como ponto de partida.
3. Confira cada seletor na aba **Console**: o resultado deve ser `1`.
   ```js
   document.querySelectorAll("input[name='usuario']").length
   ```
4. Preencha `campo_usuario`, `campo_senha`, `botao_entrar` e `url_login` (caminho sem o
   domínio). Depois de entrar, escolha para `indicador_sucesso` um elemento que só exista
   logado, como o link "Sair": `a[href*='logout']`. Para `indicador_erro`, use a caixa de
   mensagem que aparece com senha errada. Teste uma única vez, para não bloquear o usuário.
   `fragmento_url_login` é o trecho da URL de login; voltar a ela no meio da coleta indica sessão
   expirada. Se o portal usa CAPTCHA, confira se `indicador_captcha` o reconhece: o coletor para
   e avisa, nunca tenta resolver.

### 3. O portal tem API JSON? (modo `api` ou `html`)

1. Já logado, abra a aba **Network/Rede**, marque **Preserve log** e filtre por **Fetch/XHR**.
2. Navegue até a lista de turmas. Se aparecerem requisições com resposta JSON (veja em
   **Preview/Resposta**), use o modo `api` (padrão). Se os dados chegam só no HTML da página
   (filtro **Doc**), use o modo `html` (`modo_extracao="html"` em `SeletoresSige`).

### 4. Modo `api`: rotas (`RotasApi`) e campos (`CAMPOS_API`)

1. Para cada recurso (**períodos**, **turmas**, **disciplinas da turma**, **alunos da turma** e
   **diário** de uma disciplina num período), encontre a requisição na aba Network. Use
   *Botão direito → Copy → Copy URL*, apague o domínio e troque os identificadores pelos
   marcadores `{ano_letivo}`, `{turma_id}`, `{disciplina_id}` e `{periodo_id}`. Exemplo:
   `/api/turmas/{turma_id}/disciplinas/{disciplina_id}/diario?periodo={periodo_id}`.
2. Em **Preview**, anote o nome de cada campo e preencha `CAMPOS_API`. Campos aninhados usam
   ponto (`curso.nome`, `professor.nome`). Se a lista vier dentro de um objeto, como
   `{"dados": [...]}`, informe `lista="dados"`. Valores informados uma única vez na raiz do
   diário (aulas dadas/previstas) vão em `cabecalho`.
3. Teste a rota no **Console** da própria aba logada. Ela usa a sessão que você já tem e só lê
   dados:
   ```js
   await (await fetch("/api/turmas?anoLetivo=2026", { headers: { "X-Requested-With": "XMLHttpRequest" } })).json()
   ```
4. Em **Headers → Request Headers**, veja se o portal envia um token anti-CSRF (por exemplo
   `X-XSRF-TOKEN`) copiado de um cookie (como `XSRF-TOKEN`). Se enviar, preencha
   `csrf_cookie` e `csrf_header`.

### 5. Modo `html`: tabelas (`TABELAS_HTML`)

Para cada recurso, informe a `url` da página, o seletor das linhas (`table#alunos tbody tr`)
e, por coluna, o seletor relativo à linha (`td:nth-child(3)`). Para ler um atributo, use
`@atributo` (`td:nth-child(1) a@href`); para recortar um trecho, use uma regex com um grupo em
`extrair`. Confira as linhas no Console:

```js
document.querySelectorAll("table.alunos tbody tr").length
```

### 6. Situações de matrícula

Inclua em `MAPA_SITUACOES` os rótulos que o portal usa ("Transferido", "Remanejado",
"Desistente"...), em minúsculas e sem acento, apontando para `ativa`, `transferida`,
`remanejada`, `abandono` ou `cancelada`.

### 7. Valide com uma sincronização pequena

No `backend/.env`:

```
SIGE_BASE_URL=https://endereco-do-seu-sige
SIGE_COLLECTOR_MODE=playwright
SIGE_HEADLESS=false              # só no primeiro teste, para ver o navegador agindo
SIGE_REQUEST_DELAY_SECONDS=2
```

Reinicie o uvicorn e, em *Sincronizações*, rode uma coleta **incremental** de uma turma e um
período. As credenciais são digitadas no modal e descartadas logo após o login: nunca as coloque
no `.env` nem no `selectors.py`. Mensagens comuns:

| Mensagem | O que revisar |
|----------|---------------|
| "Defina a URL do SIGE…" | `SIGE_BASE_URL` (ou *Parâmetros → URL do SIGE*) |
| "Navegador Chromium não encontrado…" | rode `python -m playwright install chromium` |
| "Usuário ou senha do SIGE inválidos." logo após entrar | `indicador_sucesso` / `indicador_erro` |
| "O SIGE não respondeu ao login dentro do tempo limite." | `url_login`, seletores do formulário, `SIGE_TIMEOUT_SECONDS` |
| "A resposta de '…' veio em formato inesperado…" | `lista` e `campos` daquele recurso em `CAMPOS_API` |
| "A sessão do SIGE expirou durante a coleta…" | `fragmento_url_login` e tempo de sessão do portal |

Depois de ajustar o mapeamento, atualize os exemplos de resposta em
`tests/test_playwright_collector.py` com uma resposta **anonimizada** do portal (nomes e
matrículas fictícios) e rode `pytest tests/test_playwright_collector.py`.

> **Cuidado com o que sai do DevTools:** *Copy as cURL*, *Copy as fetch* e arquivos HAR levam
> os cookies da sua sessão e dados pessoais de estudantes. Não os salve em arquivos, tickets ou
> chats; copie apenas caminhos e nomes de campos. Ao terminar, volte `SIGE_HEADLESS=true`.

## Motor analítico (`backend/analytics.py`)

Módulo puro (sem banco nem web), coberto por testes de limite em `tests/test_analytics.py`:

- **Nota efetiva** = maior entre nota e recuperação; média aritmética das notas lançadas (nota
  ausente nunca vale zero). **Frequência** = (aulas dadas − faltas) / aulas dadas; sem aulas
  dadas, "sem dados" (nunca divisão por zero).
- **Semáforo:** vermelho se média < mínima, frequência < mínima ou faltas acima do limite anual
  (25% da carga horária); amarelo se média < mínima + 0,5 ou frequência < alerta (80%); a média
  exatamente igual à mínima e a frequência exatamente 75% não reprovam.
- **Queda brusca:** nota do período ≥ `QUEDA_BRUSCA_LIMIAR` abaixo da média dos anteriores, ou
  salto de faltas ≥ `SALTO_FALTAS_PP` pontos percentuais.
- **Quadrantes** (faltas × notas): cortes na média mínima e na frequência de alerta.
- **"Quanto falta para passar?":** nota mínima nos períodos restantes e na prova final
  (`PESO_MEDIA_ANUAL` × média anual + resto × prova ≥ `MEDIA_MINIMA_FINAL`), arredondada para
  cima em 0,1, com hipóteses opcionais por período.

O painel usa o **recorte** `acumulado` (até o período de referência) ou `periodo` (só aquele
período); por padrão, o último período com notas. Matrículas não ativas (transferidos) ficam
fora das estatísticas. Um conselho **concluído** passa a exibir a base congelada no snapshot da
reunião, e a *Memória do Conselho Anterior* compara essa base com a atual.

## Decisões de modelagem

- **Snapshots imutáveis:** cada sincronização grava uma nova versão de notas/faltas
  (`registros_academicos.snapshot_id`) e marca a anterior como `is_current = false`.
  Um índice único parcial garante uma única versão atual por aluno/turma/disciplina/período.
- **Uma sincronização por vez:** índice único parcial em `sync_jobs` (status `executando`).
- **Nota nula ≠ zero:** `NULL` significa "não lançada"; CHECKs garantem a escala 0–10.
- **Credenciais do SIGE nunca são persistidas:** não há coluna para elas; logs passam por
  filtro de mascaramento e a auditoria descarta chaves sensíveis.
- **Portabilidade:** enums como VARCHAR + CHECK, datas sempre em UTC, convenção de nomes de
  constraints; trocar para PostgreSQL é só mudar `DATABASE_URL` (e instalar `asyncpg`).
