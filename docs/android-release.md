# Build para o Google Play (teste interno)

O AAB assinado é gerado no GitHub Actions, porque o ambiente do Claude não tem
acesso ao Android SDK (o host `dl.google.com` é bloqueado pela rede).

## 1. Chave de upload (uma vez só)

O Play usa "Assinatura de apps do Google Play": o Google guarda a chave final do
app e você assina cada envio com uma **chave de upload**. Se perder a chave de
upload, dá para pedir a troca no Play Console, mas demora alguns dias. Guarde-a
num lugar seguro (gerenciador de senhas) e nunca a coloque no repositório.

Para gerar a chave num computador com Java (ou Android Studio):

```
keytool -genkeypair -v -keystore lifesnap-upload.jks -storetype PKCS12 \
  -alias lifesnap-upload -keyalg RSA -keysize 4096 -validity 10000 \
  -dname "CN=LifeSnap, O=LifeSnap, C=BR"
keytool -list -v -keystore lifesnap-upload.jks   # mostra o SHA-1 e o SHA-256
base64 -w0 lifesnap-upload.jks > lifesnap-upload.b64   # no macOS: base64 -i lifesnap-upload.jks
```

## 2. Secrets no GitHub (conta do Robson)

GitHub → rmontteiro/Lifesnap → Settings → Secrets and variables → Actions →
New repository secret:

| Nome | Valor |
|---|---|
| `LIFESNAP_UPLOAD_KEYSTORE_BASE64` | conteúdo de `lifesnap-upload.b64` (uma linha) |
| `LIFESNAP_UPLOAD_STORE_PASSWORD` | senha do keystore |
| `LIFESNAP_UPLOAD_KEY_ALIAS` | `lifesnap-upload` |
| `LIFESNAP_UPLOAD_KEY_PASSWORD` | senha da chave (a mesma, se usou uma só) |

Na aba **Variables** (valores públicos do app, do Firebase Console → Configurações
do projeto → Seus apps → app Android): `FIREBASE_API_KEY`, `FIREBASE_AUTH_DOMAIN`,
`FIREBASE_PROJECT_ID`, `FIREBASE_STORAGE_BUCKET`, `FIREBASE_MESSAGING_SENDER_ID`,
`FIREBASE_APP_ID` e `GOOGLE_WEB_CLIENT_ID`. Sem elas o AAB é gerado, mas o app
aponta para o projeto de demonstração e o login e a IA não funcionam. Para só
liberar a página de assinaturas no Play Console isso basta.

## 3. Gerar o AAB

GitHub → Actions → **Android release (AAB)** → Run workflow → versão (ex.: 1.0.0).
Ao terminar (cerca de 15 a 25 min), baixe o artefato `lifesnap-<versão>-<n>` e
extraia o `app-release.aab`. O `versionCode` é o número da execução, então cada
build novo já sobe com número maior.

O workflow confere que o manifesto final tem `com.android.vending.BILLING` e que
o AAB está assinado.

## 4. Enviar para teste interno (conta do Robson)

Play Console → Lifesnap → Testar e lançar → Teste interno → Criar nova versão →
enviar o `.aab` → aceitar a Assinatura de apps do Google Play (primeira vez) →
salvar e lançar para a lista "LifeSnap - testadores internos".

Depois do primeiro envio: a página **Monetizar → Produtos → Assinaturas** fica
disponível (ainda depende da conta de comerciante do Google Payments).

## 5. Firebase e Google Cloud (conta do Robson)

1. **Firebase Console** → criar/abrir o projeto de produção → adicionar app
   Android com pacote `com.lifesnapmobile`.
2. Firebase → Configurações do projeto → app Android → **Adicionar impressão
   digital**: cadastrar os dois SHA-1 e SHA-256:
   - da chave de upload (passo 1);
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
