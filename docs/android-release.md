# Build para o Google Play (teste interno)

O AAB assinado é gerado no GitHub Actions, porque o ambiente do Claude não tem
acesso ao Android SDK (o host `dl.google.com` é bloqueado pela rede).

## 1. Chave de upload (feito em 17/12/2026)

O Play usa "Assinatura de apps do Google Play": o Google guarda a chave final do
app e cada envio é assinado com uma **chave de upload**. Ela foi gerada no
notebook do Robson e nunca saiu de lá:

- Pasta: `~/lifesnap-chave-upload/` (permissão 700)
  - `lifesnap-upload.jks`: a chave (PKCS12, RSA 4096, alias `lifesnap-upload`)
  - `senha.txt`: a senha (a mesma para o arquivo e para a chave)
  - `lifesnap-upload.b64`: a chave em base64, numa linha, para o secret do GitHub
- Validade: até 04/05/2054.
- Impressões digitais (públicas):
  - SHA-1 `B4:80:3D:71:A0:F6:7B:4E:8B:C0:81:C0:68:B3:FF:02:32:41:ED:E0`
  - SHA-256 `50:08:F3:38:34:95:4C:E2:1A:CE:47:AD:D8:28:8E:A4:FF:06:5E:E7:9F:70:C8:4B:17:37:55:A5:32:6D:93:97`

Guarde uma cópia da pasta fora do notebook (gerenciador de senhas ou pendrive
criptografado). Se a chave se perder, o Play Console permite pedir a troca, mas
leva alguns dias. Nunca coloque esses arquivos no repositório.

## 2. Secrets no GitHub (conta do Robson)

GitHub → rmontteiro/Lifesnap → Settings → Secrets and variables → Actions →
New repository secret:

| Nome | Valor |
|---|---|
| `LIFESNAP_UPLOAD_KEYSTORE_BASE64` | conteúdo inteiro de `~/lifesnap-chave-upload/lifesnap-upload.b64` |
| `LIFESNAP_UPLOAD_STORE_PASSWORD` | conteúdo de `~/lifesnap-chave-upload/senha.txt` |
| `LIFESNAP_UPLOAD_KEY_ALIAS` | `lifesnap-upload` |
| `LIFESNAP_UPLOAD_KEY_PASSWORD` | o mesmo conteúdo de `senha.txt` |

Na aba **Variables** (valores públicos do app, do Firebase Console → Configurações
do projeto → Seus apps → app Android): `FIREBASE_API_KEY`, `FIREBASE_AUTH_DOMAIN`,
`FIREBASE_PROJECT_ID`, `FIREBASE_STORAGE_BUCKET`, `FIREBASE_MESSAGING_SENDER_ID`,
`FIREBASE_APP_ID` e `GOOGLE_WEB_CLIENT_ID`. Sem elas o AAB é gerado, mas o app
aponta para o projeto de demonstração e o login e a IA não funcionam. Para só
liberar a página de assinaturas no Play Console isso basta.

## 3. Gerar o AAB

Antes, revise as novidades em `apps/LifeSnapMobile/src/entry/news.ts`: a tela de entrada as mostra uma
vez a cada `versionCode` novo.

GitHub → Actions → **Android release (AAB)** → Run workflow → versão (ex.: 1.0.0).
Ao terminar (cerca de 15 a 25 min), baixe o artefato `lifesnap-<versão>-<n>` e
extraia o `app-release.aab`. O `versionCode` é o número da execução, então cada
build novo já sobe com número maior.

O workflow confere que o manifesto final tem `com.android.vending.BILLING` e que
o AAB está assinado.

## 4. Enviar para teste interno (conta do Robson)

O login com o Google é obrigatório. Em **Conteúdo do app → Detalhes do login**, informe uma conta Google de
teste (e-mail e senha, sem verificação em duas etapas) junto com o código de acesso, para o Google poder
analisar o app.

Play Console → Lifesnap → Testar e lançar → Teste interno → Criar nova versão →
enviar o `.aab` → aceitar a Assinatura de apps do Google Play (primeira vez) →
salvar e lançar para a lista "LifeSnap - testadores internos".

Depois do primeiro envio: a página **Monetizar → Produtos → Assinaturas** fica
disponível (ainda depende da conta de comerciante do Google Payments).

## 5. Firebase e Google Cloud (conta do Robson)

1. **Firebase Console** → criar/abrir o projeto de produção → adicionar app
   Android com pacote `lifesnap.apt`.
2. Firebase → Configurações do projeto → app Android → **Adicionar impressão
   digital**: cadastrar os dois SHA-1 e SHA-256:
   - da chave de upload (passo 1, SHA-1 `B4:80:3D:71:…:ED:E0`);
   - da **chave de assinatura do app**: Play Console → Testar e lançar →
     Configuração → Integridade do app → Assinatura de apps (aparece depois do
     primeiro envio).
3. Firebase → Authentication → Sign-in method → ativar **Google**. Copiar o
   "ID do cliente da Web" para a variável `GOOGLE_WEB_CLIENT_ID` (passo 2).
4. **Google Cloud Console** (mesmo projeto) → APIs e serviços:
   - ativar **Google Drive API** e **Google Play Android Developer API**;
   - Tela de consentimento OAuth (Google Auth Platform): tipo Externo, nome
     LifeSnap, e-mail de suporte, logo, domínio e link da política de
     privacidade; escopos `openid`, `email`, `profile` e
     `https://www.googleapis.com/auth/drive.file` (não sensível, sem auditoria);
   - enquanto o app estiver em "Teste", adicionar os e-mails dos testadores;
     publicar o app OAuth antes do lançamento público.
5. Servidor: `firebase functions:secrets:set GEMINI_API_KEY` e
   `REVIEWER_ACCESS_CODE`, depois `firebase deploy --only functions,firestore,storage`
   (precisa do plano Blaze no Firebase).
6. Play Console → Configuração → Acesso à API: vincular o projeto do Google
   Cloud e dar à conta de serviço das Functions permissão para ver dados
   financeiros e gerenciar pedidos/assinaturas (verificação das compras).
