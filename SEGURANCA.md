# Segurança do Painel Pedagógico

Este documento explica **contra o que** o painel e o intermediário se protegem, **onde** está cada
proteção no código e **o que a escola precisa configurar** no GitHub e na Cloudflare. No fim, ele
lista os riscos que nenhum código consegue eliminar e o que fazer em caso de incidente.

```
Navegador (site no GitHub Pages)  ──►  Intermediário (Cloudflare ou computador da escola)  ──►  SIGE
 senha e dados só na memória            repassa só ao SIGE, não grava, não registra
```

---

## 1. Senha e sessão do SIGE

| Ameaça | Proteção | Onde |
|--------|----------|------|
| Senha gravada ou registrada | A senha sai do campo no momento do envio, existe só num objeto em memória durante o login e é apagada em seguida, com sucesso ou erro. Nada em `localStorage`, `sessionStorage`, cookies, IndexedDB, arquivos ou logs. | `painel/src/paginas/Entrada.tsx`, `painel/src/sige/login.ts` |
| Navegador salvar a senha num computador compartilhado | Aviso abaixo do campo de senha para recusar a oferta do navegador. | `Entrada.tsx` |
| Adivinhar senhas pelo painel (ou bloquear a conta no SIGE) | Depois de 3 senhas erradas seguidas, o formulário trava por 1, 2, 4… minutos (no máximo 15). O login nunca é repetido automaticamente. | `esperaAposFalhas` em `login.ts` |
| Adivinhar senhas usando o intermediário | Limite de 5 tentativas de login por minuto e 10 a cada 15 minutos por IP, e 30 por minuto somando todos os IPs. | `worker.js` (`LIMITES`), `wrangler.toml` (`[[ratelimits]]`) |
| Sessão do SIGE vazar | Os cookies do SIGE ficam só na memória da aba e viajam num cabeçalho próprio, por HTTPS. "Sair", fechar ou recarregar a aba os descarta. | `painel/src/sige/cliente.ts` |

## 2. O site no navegador

| Ameaça | Proteção | Onde |
|--------|----------|------|
| Injeção de código (XSS) vindo de uma página do SIGE ou de um arquivo | O React exibe todo texto escapado. As páginas do SIGE são lidas com `DOMParser` num documento inerte (sem scripts, sem carregar nada) e nunca entram na tela. | `painel/src/sige/paginas.ts`, `painel/src/lib/tiposConfiaveis.ts` |
| XSS que escape das outras defesas | **CSP** rígida: só scripts e estilos do próprio site; sem `eval`, sem estilos ou scripts inline. **Trusted Types**: o navegador recusa qualquer HTML ou script em texto, exceto pela única política do painel (`sige-html`), usada só para ler o SIGE. | `painel/src/lib/seguranca.ts` (`montarCsp`), `painel/vite.config.ts` |
| Roubo de dados para outro servidor | A CSP só permite conexões com o intermediário configurado (`connect-src`). Sem ele, nenhuma. | `montarCsp` |
| Clickjacking (site falso emoldura o painel e sobrepõe botões ao login) | O GitHub Pages não permite o cabeçalho que proíbe molduras, então o painel se recusa a abrir dentro de um iframe. | `estaEmMoldura` em `seguranca.ts`, `painel/src/paginas/EmMoldura.tsx` |
| Endereço do intermediário inseguro na publicação | O build falha se `VITE_INTERMEDIARIO_URL` não for `https` (ou `http://localhost`, no plano B), ou se tiver usuário, `?` ou `#`. | `validarIntermediario` em `seguranca.ts` |
| Computador esquecido aberto | Saída automática após 30 minutos sem uso, medida pelo relógio: ao voltar a uma aba em segundo plano, o tempo vencido é conferido na hora, e o primeiro clique depois do prazo não renova a sessão. | `painel/src/estado/Sessao.tsx` |
| Botão Voltar mostrar dados depois de sair do site | Ao sair da página (outro site, fechar a aba), os dados e a sessão são apagados antes. | `Sessao.tsx` (`pagehide`) |
| Dados de estudantes enviados a serviços externos | Sem tradução automática (`translate="no"`), sem referer (`no-referrer`), sem fontes, scripts ou análises de terceiros, e páginas fora dos buscadores (`noindex`). | `painel/index.html` |
| Arquivo baixado espalhado por aí | Antes de baixar dados reais, o painel pede confirmação e lembra a LGPD. O nome `sige-dados-*.json` é recusado pelo repositório. | `painel/src/componentes/Layout.tsx`, `.gitignore`, workflow |
| Arquivo malicioso aberto no painel | Limite de 50 MB, JSON validado campo a campo (tipos, tamanhos, faixas, repetições), e um objeto novo montado só com campos conhecidos. | `painel/src/dados/validar.ts` |

## 3. O intermediário

| Ameaça | Proteção | Onde |
|--------|----------|------|
| Outro site usar o intermediário | Só aceita origens de `ORIGENS_PERMITIDAS`: `https` (ou `http://localhost`), sem curinga `*`, `null` ou caminho. Pedidos sem `Origin` são recusados. | `listaOrigens` em `worker.js` |
| Formulário comum de outro site (sem a checagem prévia de CORS) | O corpo precisa ser `application/json`. Isso obriga o navegador a perguntar antes ao intermediário, que recusa origens desconhecidas. | `worker.js` |
| Usar o intermediário como repassador para qualquer site (SSRF) | Destino fixo no SIGE. `SIGE_BASE` só aceita `https://*.seduc.ce.gov.br`. Redirecionamentos para fora do SIGE não são seguidos. | `baseSige`, `seguir` |
| Caminhos maliciosos (`..`, `%2e%2e`, `~`, `\`, `web.config`) | Só páginas `.asp`, `.aspx`, `.htm`, `.html`, scripts `.js` (lidos só para o mapa) ou pastas, com caracteres seguros. O endereço final é conferido de novo depois de montado. | `CAMINHO_VALIDO` |
| Alterar ou apagar dados no SIGE | Formulário (POST) só para o login. Páginas com "excluir", "apagar", "remover", "gravar", "salvar"… nunca são abertas, nem por GET. | `CAMINHOS_POST`, `ACOES_PROIBIDAS` |
| Injeção de cabeçalhos ou cookies | Nomes de campo só com caracteres simples e valores sem caracteres de controle. Cookies fora do padrão são descartados. | `lerPedido`, `lerCookies`, `aplicarSetCookie` |
| Sobrecarga (pedidos ou respostas enormes, conexões lentas) | Pedido de até 32 KB, sessão de até 8 KB e resposta de até 5 MB, lidos aos poucos e cortados ao passar do limite. Limite de 25 s por pedido e de 60 pedidos por minuto por IP. | `lerLimitado`, `LIMITES` |
| Resposta do intermediário aberta direto no navegador | Volta como `text/plain`, em `sandbox`, sem cache, proibida em molduras e com `nosniff`: o HTML do SIGE nunca é interpretado ali. | `SEGURANCA` em `worker.js` |
| Vazamento por logs | O intermediário não escreve logs. Erros internos voltam como uma mensagem genérica. A observabilidade da Cloudflare fica desligada. | `worker.js`, `wrangler.toml` |

### Intermediário no computador da escola (plano B)

| Ameaça | Proteção | Onde |
|--------|----------|------|
| Alguém da rede usar o intermediário | Escuta só no próprio computador (`localhost`). | `intermediario/servidor-local.mjs` |
| DNS rebinding (site malicioso aponta o próprio domínio para 127.0.0.1) | Pedidos com cabeçalho `Host` diferente de `localhost` são recusados. | `hostPermitido` |
| Enganar o limite de tentativas | O IP usado é o da conexão; cabeçalhos como `X-Forwarded-For` enviados pelo cliente são descartados. | `criarServidor` |

## 4. Código, dependências e publicação

| Ameaça | Proteção | Onde |
|--------|----------|------|
| Pacote npm adulterado (como os worms de 2025) | Scripts de instalação desligados (`ignore-scripts`), nada instalado direto do git, só versões publicadas há pelo menos 7 dias, e versões fixadas pelo `package-lock.json` com verificação de integridade. | `painel/.npmrc`, `intermediario/.npmrc` |
| Dependência com falha conhecida | A publicação para se houver falha moderada ou pior no código que vai para o navegador, ou falha crítica nas ferramentas. As assinaturas do registro npm também são conferidas (`npm audit signatures`). | `.github/workflows/pages.yml` |
| Ação do GitHub trocada por código malicioso | As ações são fixadas pelo commit, não por etiqueta. Nenhuma permissão por padrão, cada job pede só o que usa, sem credenciais guardadas no checkout e sem cache entre execuções. | `pages.yml`, `codeql.yml` |
| Atualizações esquecidas | O Dependabot propõe atualizações toda semana, esperando 7 dias por versões novas; correções de segurança não esperam. | `.github/dependabot.yml` |
| Falhas no próprio código | Análise CodeQL (regras `security-extended`) do JavaScript/TypeScript e dos workflows, em todo push, pull request e toda semana. | `.github/workflows/codeql.yml` |
| Dados de estudantes ou segredos no repositório | O `.gitignore` ignora JSON do SIGE, bancos, `.env`, `.dev.vars` e chaves. O workflow **falha antes de publicar** se encontrar algum deles, um JSON com `"origem": "sige"`, uma chave privada ou um token conhecido. | `.gitignore`, `pages.yml` |
| Site publicado sem as proteções | Depois do build, o workflow confere que a CSP e os Trusted Types estão no `index.html`, que não há mapas de código-fonte nem dados reais. | `pages.yml` |

---

## 5. O que a escola precisa configurar

O código não alcança estas configurações das contas. Faça uma vez, depois de publicar
(veja [PUBLICAR.md](PUBLICAR.md)):

**Contas**
- [ ] GitHub e Cloudflare com **verificação em duas etapas** (de preferência chave de acesso/passkey).

**GitHub: repositório → Settings**
- [ ] **Actions → General → Actions permissions**: permitir só ações do GitHub e marcar
      **Require actions to be pinned to a full-length commit SHA**.
- [ ] **Actions → General → Workflow permissions**: **Read repository contents and packages
      permissions** e desmarcar **Allow GitHub Actions to create and approve pull requests**.
- [ ] **Actions → General → Fork pull request workflows**: exigir aprovação para colaboradores externos.
- [ ] **Advanced Security** (ou **Code security**): ligar **Dependabot alerts**, **Dependabot
      security updates**, **Secret Protection** (varredura de segredos e **push protection**) e
      **Private vulnerability reporting**.
- [ ] **Rules → Rulesets → New branch ruleset** para `main`: **Restrict deletions** e **Block force pushes**.
- [ ] **Environments → github-pages → Deployment branches and tags**: só `main`.
- [ ] Dar acesso de escrita ao repositório só a quem realmente mantém o painel.

**Cloudflare: Worker `sige-intermediario`**
- [ ] `ORIGENS_PERMITIDAS` só com o endereço do site (nada de `localhost` em produção).
- [ ] **Observability / Logs** desligados.
- [ ] Publicar pelo terminal (Caminho A do guia), que já aplica os limites de `wrangler.toml`.
      Pelo painel da Cloudflare (Caminho B), valem só os limites em memória do código, um pouco
      menos rigorosos porque cada servidor da Cloudflare conta separado.

---

## 6. O que nenhum código consegue impedir

- **Cópias falsas do site.** O código é público: alguém pode publicar uma cópia que capture senhas.
  O intermediário da escola recusa essas cópias, mas um golpista pode montar o próprio. Divulgue
  o endereço oficial e oriente a equipe a conferir a barra de endereços antes de digitar a senha.
- **Computador ou navegador comprometido.** Vírus e extensões maliciosas leem tudo o que está na
  tela e no teclado. Use o painel em computadores confiáveis e com poucas extensões.
- **O intermediário vê a senha em trânsito.** Ele precisa repassá-la ao SIGE. Por isso o código é
  aberto, não registra nada e roda numa conta controlada pela escola. Quem tem acesso à conta da
  Cloudflare poderia trocar o código: proteja essa conta.
- **A sessão continua válida no SIGE até expirar.** "Sair" apaga os cookies do painel, mas o SIGE
  só encerra a sessão quando ela vence. Uma próxima versão pode passar a chamar o "Sair" do próprio SIGE.
- **Limites aproximados.** Os limites da Cloudflare valem por região e são aproximados. Contra um
  ataque distribuído em muitos IPs, o limite total protege o SIGE, mas pode deixar o login
  indisponível por alguns minutos.
- **GitHub Pages sem cabeçalhos próprios.** Por isso a CSP vai numa tag `<meta>`, e a proteção
  contra molduras é feita em JavaScript. Com um domínio próprio atrás da Cloudflare, dá para
  enviar esses cabeçalhos de verdade.

## 7. Em caso de incidente

1. **Desligue o acesso:** apague o Worker na Cloudflare (o login para na hora) e, se preciso,
   desative o GitHub Pages em **Settings → Pages**.
2. **Senhas:** quem usou o painel no período deve trocar a senha do SIGE pelo site oficial.
3. **Contas:** troque as senhas do GitHub e da Cloudflare e revogue tokens e sessões abertas.
4. **Dados:** apague arquivos `sige-dados-*.json` de lugares indevidos. Se algum foi parar no
   repositório, remova-o também do histórico do Git.
5. **LGPD:** avise a direção da escola, que avalia a comunicação à SEDUC e à ANPD.

## 8. Como conferir

```powershell
cd painel; npm test
```

```powershell
cd intermediario; npm test
```

Os testes simulam os ataques das tabelas acima: origens falsas, caminhos maliciosos, envio de
formulários proibidos, cookies e cabeçalhos injetados, pedidos e respostas gigantes, excesso de
tentativas de login, DNS rebinding, endereço inseguro do intermediário, CSP e Trusted Types.
