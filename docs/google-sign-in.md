# Login com Google

O app exige login com a conta Google antes de abrir. A conta identifica a pessoa
no servidor (assinatura, cota de análises da IA e família) e será usada no backup
dos registros no Google Drive.

## Como funciona

1. A tela "Entrar com o Google" abre o seletor de contas do Android
   (`@react-native-google-signin/google-signin`).
2. O Google devolve um ID token, que o app entrega ao Firebase Auth
   (`GoogleAuthProvider.credential` + `signInWithCredential`).
3. Se a pessoa já usava o app com uma sessão temporária (anônima), a sessão é
   vinculada à conta Google (`linkWithCredential`), mantendo o mesmo uid, a
   assinatura e os registros.
4. O login fica guardado no celular (`getReactNativePersistence(AsyncStorage)`).
   O botão "Sair" na tela inicial sai do Google e do Firebase; os registros
   continuam no celular.

Com os emuladores (`LIFESNAP_USE_EMULATORS=true`) aparece também "Entrar sem
conta", que cria uma sessão anônima só para desenvolvimento. Em produção não há
sessão anônima: sem login, as chamadas ao servidor param com "Entre com sua conta
Google para continuar."

## Configuração antes de publicar

1. Firebase Console → Authentication → Sign-in method → ativar **Google**.
2. Google Cloud Console (mesmo projeto) → Credenciais:
   - copiar o **ID do cliente da Web** criado pelo Firebase e definir
     `GOOGLE_WEB_CLIENT_ID` no build do app (lido pelo `babel.config.js`);
   - criar um cliente OAuth **Android** com o pacote `com.lifesnapmobile` e o
     SHA-1 do certificado de upload **e** o SHA-1 da "Chave de assinatura do app"
     do Play Console (Play Console → Configuração → Integridade do app).
3. Tela de consentimento OAuth: nome LifeSnap, e-mail de suporte, link da
   política de privacidade.

Sem o SHA-1 correto o Android devolve `DEVELOPER_ERROR` e o login falha.
