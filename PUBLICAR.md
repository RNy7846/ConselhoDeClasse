# Como publicar o Painel Pedagógico

Este guia coloca o painel no ar em duas partes:

1. o **intermediário**, na Cloudflare (gratuito), que repassa os pedidos do navegador para o SIGE;
2. o **site**, no GitHub Pages (gratuito), publicado automaticamente a cada atualização.

```
Navegador (site no GitHub Pages)  ──►  Intermediário (Cloudflare)  ──►  sige.seduc.ce.gov.br
   senha e dados só na memória          repassa, não grava nada           SIGE oficial
```

Por que existe o intermediário: o navegador não deixa um site conversar diretamente com outro
domínio (regra de segurança chamada CORS). O intermediário só aceita pedidos vindos do seu site,
só repassa para o SIGE e não guarda nem registra nada.

> **Antes de começar**
> - Conta no [GitHub](https://github.com) e na [Cloudflare](https://dash.cloudflare.com/sign-up), ambas gratuitas.
> - [Node.js LTS](https://nodejs.org) e [Git](https://git-scm.com) instalados no computador.
> - Escolha o nome do repositório. Nos exemplos: usuário `escola-exemplo`, repositório `painel`.
>   O site ficará em `https://escola-exemplo.github.io/painel/`.

---

## Parte 1: Intermediário na Cloudflare

Escolha **um** dos caminhos.

### Caminho A: pelo terminal (recomendado)

1. Abra `intermediario/wrangler.toml` e troque o endereço em `ORIGENS_PERMITIDAS` pelo do seu
   site, **só a origem**, em **letras minúsculas** (o navegador sempre envia assim), sem o nome
   do repositório e sem barra no final:

   ```toml
   ORIGENS_PERMITIDAS = "https://escola-exemplo.github.io"
   ```

2. No PowerShell, dentro da pasta do projeto:

   ```powershell
   cd intermediario
   ```

   ```powershell
   npm ci
   ```

   ```powershell
   npx wrangler@4 login
   ```

   ```powershell
   npm run deploy
   ```

3. O último comando mostra o endereço do intermediário, algo como
   `https://sige-intermediario.SEU-SUBDOMINIO.workers.dev`. Guarde-o. Ele também lista os
   limites de uso já configurados (`LIMITE_PEDIDOS`, `LIMITE_LOGIN`, `LIMITE_LOGIN_TOTAL`),
   que impedem alguém de usar o intermediário para adivinhar senhas.

### Caminho B: pelo painel da Cloudflare (sem terminal)

> Por este caminho os limites de uso de `wrangler.toml` não são aplicados; valem só os limites
> em memória do próprio código, um pouco menos rigorosos. Prefira o Caminho A quando puder.

1. Em [dash.cloudflare.com](https://dash.cloudflare.com): **Workers & Pages → Create → Create Worker**.
   Dê o nome `sige-intermediario` e clique em **Deploy**.
2. Clique em **Edit code**, apague o código de exemplo, cole todo o conteúdo de
   `intermediario/worker.js` e clique em **Deploy**.
3. Em **Settings → Variables and Secrets → Add**, crie a variável de texto
   `ORIGENS_PERMITIDAS` com o valor `https://escola-exemplo.github.io` (a origem do seu site).
4. Em **Settings → Observability**, deixe os **logs desativados** (o intermediário não registra
   nada, e os logs da plataforma também não devem registrar).
5. O endereço aparece no topo da página do Worker (`https://sige-intermediario.….workers.dev`).

### Conferindo

Abra no navegador `https://sige-intermediario.SEU-SUBDOMINIO.workers.dev/saude`. Deve aparecer:

```json
{"ok":true,"destino":"sige.seduc.ce.gov.br"}
```

---

## Parte 2: Site no GitHub Pages

1. Crie um repositório novo no GitHub (botão **New**), por exemplo `painel`, **sem** README.
   No plano gratuito, o GitHub Pages exige repositório **público**. Isso é seguro: o repositório
   tem só código; dados de estudantes nunca entram nele (veja "Proteções" abaixo).

2. No PowerShell, na pasta raiz do projeto, envie o código. Antes do `commit`, confira a lista
   que o `git status` mostra: não pode haver nenhum arquivo `.json` baixado do painel, `.db` ou `.env`.

   ```powershell
   git init
   ```

   ```powershell
   git add .
   ```

   ```powershell
   git status
   ```

   ```powershell
   git commit -m "Painel pedagógico"
   ```

   ```powershell
   git branch -M main
   ```

   ```powershell
   git remote add origin https://github.com/escola-exemplo/painel.git
   ```

   ```powershell
   git push -u origin main
   ```

3. No repositório, em **Settings → Pages → Build and deployment → Source**, escolha
   **GitHub Actions**.

4. Em **Settings → Secrets and variables → Actions → aba Variables → New repository variable**:
   - Nome: `VITE_INTERMEDIARIO_URL`
   - Valor: o endereço do intermediário (`https://sige-intermediario.SEU-SUBDOMINIO.workers.dev`)

5. Em **Actions → Publicar painel → Run workflow**, rode a publicação. Em 2 a 3 minutos o site
   fica disponível em `https://escola-exemplo.github.io/painel/`.

Depois disso, cada `git push` na branch `main` publica de novo automaticamente.

6. Ligue as proteções da conta e do repositório (verificação em duas etapas, ações fixadas por
   commit, Dependabot, varredura de segredos, proteção da branch `main`). A lista completa, com o
   caminho de cada opção, está em [SEGURANCA.md](SEGURANCA.md#5-o-que-a-escola-precisa-configurar).
   Leva uns 10 minutos e só precisa ser feito uma vez.

---

## Parte 3: Primeiro acesso

1. Abra o site e clique em **Ver um exemplo** para conferir os painéis com dados fictícios.
2. Clique em **Sair**, escolha **Estado** ou **Município** e entre com o usuário e a senha do SIGE.
3. O painel abre a lista de turmas e começa a ler as notas sozinho; cada turma aparece assim que
   fica pronta. Se a leitura falhar, o menu **Mais → Diagnóstico do SIGE** testa o caminho passo
   a passo e gera um texto anonimizado para enviar a quem cuida do painel.

---

## Se o firewall do SIGE bloquear a Cloudflare (plano B)

O SIGE tem um firewall (F5) que pode recusar pedidos vindos de servidores na nuvem. Nesse caso o
painel mostra: *"O firewall do SIGE recusou o acesso pelo intermediário…"*.

A saída é rodar o intermediário **num computador da escola**. O pedido ao SIGE passa a sair da
internet da escola, como quando alguém usa o SIGE pelo navegador.

1. No computador da escola, instale o Node.js LTS e copie a pasta `intermediario`.
2. No PowerShell, dentro dela:

   ```powershell
   npm ci
   ```

   ```powershell
   $env:ORIGENS_PERMITIDAS = "https://escola-exemplo.github.io"; npm run local
   ```

   Deixe a janela aberta enquanto usa o painel. O intermediário só atende o próprio computador
   (`localhost`), nunca a rede.

3. No GitHub, mude a variável `VITE_INTERMEDIARIO_URL` para `http://localhost:8787` e rode
   **Publicar painel** de novo. A partir daí o site funciona nos computadores que estiverem com
   o intermediário local aberto.
4. Na primeira vez, o Chrome ou o Edge pode perguntar se o site pode acessar dispositivos da rede
   local: responda **Permitir**.

Para usar em um computador só, sem GitHub, também dá para rodar tudo localmente:
`npm run local` na pasta `intermediario` e `npm run dev` na pasta `painel`, e abrir
`http://localhost:5173`.

---

## Proteções que já vêm prontas

Resumo (detalhes, arquivos e limites em [SEGURANCA.md](SEGURANCA.md)):

| Risco | Proteção |
|-------|----------|
| Senha do SIGE vazar | Fica só na memória durante o login e é apagada em seguida. Nunca vai para arquivo, `localStorage`, log ou GitHub. |
| Adivinhar senhas | O painel trava o login após 3 senhas erradas seguidas; o intermediário limita tentativas por IP e no total. |
| Código malicioso no site (XSS) | Política de segurança (CSP) rígida e Trusted Types: o navegador recusa scripts e HTML injetados. |
| Site falso emoldurando o painel | O painel não abre dentro de outra página. |
| Outro site usar o seu intermediário | Só aceita a origem em `ORIGENS_PERMITIDAS`, só repassa para o SIGE, só lê páginas e só envia o formulário de login. |
| Dados de estudantes no repositório | O `.gitignore` ignora os arquivos de dados e segredos, e o workflow **falha antes de publicar** se encontrar algum. |
| Computador esquecido aberto | Saída automática após 30 minutos sem uso; tudo é apagado ao sair, fechar ou recarregar. |
| Pacotes ou ações adulterados | Sem scripts de instalação, versões com pelo menos 7 dias, auditoria e assinaturas conferidas, ações fixadas por commit e análise CodeQL. |
| Sobrecarregar o SIGE | Uma requisição por vez, com pausa, poucas tentativas e espera crescente. O login nunca é repetido automaticamente. |

**O arquivo de "Mais → Baixar os dados (.json)" tem nomes, notas e faltas de estudantes.** Guarde-o em local
seguro da escola, não envie por aplicativos de mensagem e nunca o coloque no repositório.

---

## Problemas comuns

| Mensagem ou sintoma | O que fazer |
|---------------------|-------------|
| "O intermediário ainda não foi configurado nesta publicação…" | Crie a variável `VITE_INTERMEDIARIO_URL` (Parte 2, passo 4) e rode **Publicar painel** de novo. |
| "Este site não está autorizado no intermediário…" | `ORIGENS_PERMITIDAS` está diferente da origem do site. Use só `https://usuario.github.io`, sem o repositório e sem barra no final. |
| "Sem conexão com o intermediário…" | Confira o endereço em `/saude` (Parte 1). No plano B, a janela do `npm run local` precisa estar aberta. |
| "O firewall do SIGE recusou o acesso…" | Use o plano B. |
| "O SIGE pediu uma verificação 'não sou um robô'…" | Entre uma vez pelo SIGE oficial no navegador e tente de novo mais tarde. |
| "O SIGE respondeu: …" ou "não aceitou o usuário e a senha" | Confira usuário, senha e Estado/Município. |
| O workflow falhou em "Nenhum dado real ou segredo no repositório" | Um arquivo com dados ou uma chave foi enviado. Apague-o do repositório **e do histórico**, guarde-o fora do Git e troque a chave. |
| O workflow falhou com "VITE_INTERMEDIARIO_URL inválida" | Use o endereço `https://…workers.dev` do intermediário, sem `?`, `#` ou barra extra (no plano B, `http://localhost:8787`). |
| O workflow falhou numa etapa de "Vulnerabilidades" ou "Assinaturas" | Uma dependência tem falha conhecida. Aceite o pull request do Dependabot que a corrige e publique de novo. |
| "Muitas tentativas de login seguidas…" ou "Por segurança, espere…" | Proteção contra quem tenta adivinhar senhas. Espere o tempo indicado e confira usuário, senha e Estado/Município. |
| "O Painel Pedagógico não abre dentro de outra página" | Alguém abriu o painel dentro de outro site. Digite o endereço oficial direto na barra do navegador. |
| "O painel só lê o SIGE…" | O intermediário bloqueou uma página que altera dados. É o comportamento esperado. |
| A página do GitHub mostra 404 | Confira se **Settings → Pages → Source** está em **GitHub Actions** e se o workflow terminou com sucesso. |

Para desligar tudo: apague o Worker na Cloudflare e desative o Pages em **Settings → Pages**.
