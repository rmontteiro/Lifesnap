# Publicar as funções do servidor (Firebase)

Passo a passo para colocar no ar a IA (`analyzeRecord`), a verificação de assinatura e o código
de revisor. Faça tudo no seu computador, num terminal (PowerShell no Windows, Terminal no Mac).

## 0. Antes de começar (uma vez só)

1. **Node.js 22**: instale em <https://nodejs.org> (versão 22 LTS). Confira com `node -v`.
2. **Projeto Firebase de produção**: é o mesmo cujo ID está na variável `FIREBASE_PROJECT_ID` do build do app.
3. **Plano Blaze** no Firebase (Console › engrenagem › Uso e faturamento › Modificar plano). Funções 2ª geração
   exigem Blaze. O uso do LifeSnap fica muito abaixo da cota grátis; crie um alerta de orçamento (ex.: US$ 10).
4. No Console do Firebase, crie o **Firestore** (Build › Firestore Database › Criar banco, região
   `southamerica-east1`) e ative o **Storage** (Build › Storage › Começar).

## 1. Instalar e entrar na CLI do Firebase

```sh
npm install -g firebase-tools
firebase login
```

## 2. Baixar o código e instalar dependências

```sh
git clone https://github.com/rmontteiro/lifesnap.git
cd lifesnap
npm install
```

(Se já tem a pasta: `cd lifesnap`, `git pull` e `npm install`.)

## 3. Escolher o projeto de produção

```sh
firebase use --add
```

Escolha o projeto do LifeSnap na lista e dê o apelido `prod`. Os comandos seguintes passam a usar esse
projeto (confira com `firebase use`).

## 4. Chave da IA (Gemini)

1. Abra <https://aistudio.google.com/apikey>, clique em **Criar chave de API** e escolha o **mesmo projeto**
   do Firebase. Ative o faturamento da chave (plano pago): no plano grátis o Google pode usar os dados para
   treinar modelos, o que contraria a política de privacidade do app.
2. Grave a chave como segredo (a CLI pede o valor; cole e tecle Enter):

```sh
firebase functions:secrets:set GEMINI_API_KEY
```

## 5. Código de acesso do revisor

1. Gere um código forte de 20 caracteres:
   - Mac/Linux: `openssl rand -hex 10 | tr a-f A-F`
   - Windows (PowerShell): `-join ((48..57)+(65..70) | Get-Random -Count 20 | % {[char]$_})`
2. Guarde o código (vai também no Play Console) e grave como segredo:

```sh
firebase functions:secrets:set REVIEWER_ACCESS_CODE
```

### Chave do Aptoide

`verifyAptoidePurchase` precisa do segredo `APTOIDE_API_KEY` (Aptoide Connect › API Keys). Sem ele o deploy para e pede o
valor. Antes de ter a chave, grave `pendente`: o resto funciona, e só as compras feitas pelo Aptoide não são confirmadas.

```sh
firebase functions:secrets:set APTOIDE_API_KEY
```

### Conta que envia os avisos por e-mail

1. Crie uma conta Google só para o app (por exemplo `lifesnap.avisos@gmail.com`), ligue a verificação em duas
   etapas e gere uma **senha de app** em <https://myaccount.google.com/apppasswords>.
2. Grave o endereço e a senha de app como segredos:

```sh
firebase functions:secrets:set SMTP_USER
firebase functions:secrets:set SMTP_PASSWORD
```

Outro provedor de SMTP (porta 465) também serve: informe o servidor no parâmetro `SMTP_HOST`
(padrão `smtp.gmail.com`).

### Sala do Meet pelo app

No Google Cloud (mesmo projeto do login), ative a **Google Meet REST API** e, na tela de consentimento OAuth,
adicione o escopo `https://www.googleapis.com/auth/meetings.space.created`. Ele é "sensível": até o Google
verificar o app, quem usar o botão vê o aviso de app não verificado, e há um limite de usuários.

## 6. Publicar

```sh
firebase deploy --only functions,firestore,storage,hosting
```

- `hosting` publica as páginas de `site/`: `https://lifesnap-12902.web.app/privacidade` (política de privacidade) e
  `https://lifesnap-12902.web.app/excluir-conta` (pedido de exclusão exigido pelo Google Play). O app abre a primeira.

- Antes de enviar, o deploy compila o código (`npm run build` na raiz), que também empacota
  `@lifesnap/shared` em `functions/vendor/`.
- Na primeira vez a CLI ativa sozinha as APIs necessárias (Cloud Functions, Cloud Build, Artifact Registry,
  Secret Manager, Eventarc, Pub/Sub, Cloud Scheduler) e pode levar de 5 a 15 minutos. Se perguntar se pode
  ativar uma API, responda `Y`.
- Se perguntar sobre "cleanup policy" das imagens, aceite o padrão (apaga imagens com mais de 1 dia).

## 7. Conferir

```sh
firebase functions:list
```

Deve listar `analyzeRecord`, `getSubscriptionStatus`, `redeemReviewerAccess`, `verifyPlaySubscription`, `deleteMyAccount`, as da
família (`getMyFamily`, `createFamilyInvite`, `acceptFamilyInvite`…) e as demais. No app: Assinatura › **Tenho um código de acesso** › digite o código do passo 5. Depois registre algo
por foto, áudio ou texto: a IA deve preencher os campos.

## Problemas comuns

| Mensagem | O que fazer |
| --- | --- |
| `Your project must be on the Blaze plan` | Passo 0.3 |
| `No matching version found for @lifesnap/shared` | Rode `git pull` (a correção está no repositório) e publique de novo |
| `Firebase Storage has not been set up` | Ative o Storage (passo 0.4) ou publique sem ele: `--only functions,firestore` |
| `Permission denied` ao ativar APIs | Entre na CLI com a conta dona do projeto (`firebase login --reauth`) |
| No app, ainda `internal` | Confira se o app foi gerado com o mesmo `FIREBASE_PROJECT_ID` do projeto publicado |
