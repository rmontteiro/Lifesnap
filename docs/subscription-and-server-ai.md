# IA no servidor e assinatura obrigatória

Decisão do Robson (16/12/2026): **só a análise de IA vai para o servidor**. Todo o resto
(armazenamento dos registros, agenda, índice SQLite, backup no Google Drive) acontece no celular.
O uso da IA exige **assinatura ativa** do app.

## Fluxo

```
Celular                                   Servidor (Cloud Functions)
───────                                   ──────────────────────────
captura foto / áudio / PDF / texto / formulário
        │  analyzeRecord({ kind, ... })
        ├──────────────────────────────▶  1. exige login (Firebase Auth)
        │                                 2. exige assinatura ativa (users/{uid}/billing/subscription)
        │                                 3. limite diário por usuário (AI_DAILY_LIMIT, padrão 50)
        │                                 4. Gemini analisa e o resultado é revalidado
        │  ◀──────────────────────────────┤  devolve { extraction } — o conteúdo NÃO é gravado
revisão humana → salva localmente (SQLite/Drive)
```

### Tipos de registro aceitos por `analyzeRecord`

| kind | conteúdo | limite |
|---|---|---|
| `photo` | `mimeType` image/*, `dataBase64` | 7 MB |
| `audio` | `mimeType` audio/*, `dataBase64` | 7 MB |
| `document` | `mimeType` application/pdf ou image/*, `dataBase64` | 7 MB |
| `text` | `text` (texto livre digitado ou colado) | 8.000 caracteres |
| `manual` | `fields` { title, category, dueDate, amount, person, action, notes } | 8.000 caracteres |

No `manual`, a IA confere e completa o que a pessoa digitou, com as mesmas regras (nunca inventa).

## Assinatura (Google Play Billing)

1. O app compra a assinatura com a Google Play Billing Library e recebe um `purchaseToken`.
2. O app chama `verifyPlaySubscription({ purchaseToken })`.
3. O servidor consulta a API Android Publisher (`purchases.subscriptionsv2.get`), confirma o produto,
   faz o *acknowledge* (sem isso a Google estorna em 3 dias) e grava o direito de uso.
4. Notificações em tempo real da Play (RTDN, via Pub/Sub, função `playBillingNotifications`)
   atualizam renovações, cancelamentos e estornos.
5. Um token pertence a uma conta por vez; verificar de outra conta (reinstalação) move o acesso.
   O token bruto não é gravado, só o hash SHA-256.

`getSubscriptionStatus()` devolve `{ required, active, productId, expiryTimeMillis, state }` para o app.

### Configuração em produção

| Parâmetro | Padrão | O que é |
|---|---|---|
| `PLAY_PACKAGE_NAME` | `com.lifesnapmobile` | nome do pacote Android |
| `PLAY_SUBSCRIPTION_PRODUCTS` | `lifesnap_premium` | IDs de produto aceitos, separados por vírgula |
| `PLAY_RTDN_TOPIC` | `play-billing` | tópico Pub/Sub das notificações da Play |
| `AI_DAILY_LIMIT` | `50` | análises por usuário por dia (teto de custo) |
| `BILLING_MODE` | `play` | `disabled` só para desenvolvimento local (libera a IA sem assinatura) |

Passos no Google Play Console / Cloud:
1. Criar o produto de assinatura (ex.: `lifesnap_premium`) e o preço no Play Console.
2. Dar à conta de serviço das Cloud Functions acesso à API (Play Console → Usuários e permissões,
   permissão de ver dados financeiros e gerenciar pedidos/assinaturas) e ativar a Google Play Android Developer API no projeto.
3. Criar o tópico Pub/Sub `play-billing`, dar permissão de publicação a `google-play-developer-notifications@system.gserviceaccount.com`
   e configurá-lo em Play Console → Monetização → Notificações em tempo real.

## Código de acesso para o revisor do Google Play

O revisor do Google não pode pagar assinatura. Por isso a tela de assinatura tem o link
**"Tenho um código de acesso"**. O código digitado vai para a função `redeemReviewerAccess`, que:

- compara com o segredo `REVIEWER_ACCESS_CODE` (maiúsculas, espaços e hífens são ignorados; segredos com
  menos de 16 caracteres são recusados, ou seja, sem segredo a função fica desligada);
- libera a IA para aquela conta por **30 dias** (`productId: reviewer_access`, `state: REVIEWER_ACCESS`);
- nunca substitui uma assinatura paga ativa;
- aceita no máximo 5 tentativas erradas por conta por dia.

Configurar:
1. Gerar um código forte, por exemplo `openssl rand -hex 10 | tr a-f A-F` (20 caracteres).
2. `firebase functions:secrets:set REVIEWER_ACCESS_CODE` e colar o código; depois `firebase deploy --only functions`.
3. Play Console → Conteúdo do app → Detalhes do login → "Sim, partes do app são restritas", com a instrução:
   "Abra Assinatura › Tenho um código de acesso, digite o código e toque em Ativar código. A IA fica liberada por 30 dias."
4. Para desligar, troque ou apague o segredo e faça o deploy de novo. Acessos já liberados vencem sozinhos em 30 dias.

## No app (`react-native-iap`)

`SubscriptionScreen` conecta à Google Play, busca o produto `lifesnap_premium` (constante
`SUBSCRIPTION_SKUS` em `src/billing/playBilling.ts`) e mostra o preço que a Play devolve.
Se houver uma oferta configurada no Play Console (ex.: 7 dias grátis), ela é usada automaticamente.
Depois da compra, o token vai para `verifyPlaySubscription`; só com a resposta do servidor a compra é
finalizada (`finishTransaction`). "Restaurar compras" reenvia as compras ativas da conta Google.

Para testar de verdade é preciso publicar um build (faixa de teste interno) no Play Console com o
produto criado, e usar uma conta de testador de licença. Emulador sem Play Store mostra "Google Play indisponível".

## Pendente

- Captura real de foto, áudio e PDF no app (hoje a tela inicial ainda é demonstrativa).
- Login com conta Google em vez de anônimo, para a assinatura acompanhar o usuário entre aparelhos.
