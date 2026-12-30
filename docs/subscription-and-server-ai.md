# IA no servidor e assinatura obrigatória

Decisão do Robson (16/12/2026): **só a análise de IA vai para o servidor**. Todo o resto
(armazenamento dos registros, agenda, índice SQLite, backup no Google Drive) acontece no celular.
O uso da IA exige **assinatura ativa** do app, exceto pelas leituras grátis abaixo.

## Leituras grátis e uso sem conta (29/12/2026)

- Desde 30/12/2026 o app exige login com o Google (tela de entrada). As versões até a 1.2 abrem sem login e, na
  primeira leitura por IA, criam uma **conta anônima** do Firebase. Enquanto elas estiverem em uso, é preciso ligar o provedor **Anônimo** em Firebase › Authentication › Método de login; desligado, o app pede o Google.
- O app envia `device`, um SHA-256 do ANDROID_ID. Sem ele não há leitura grátis (versões antigas continuam como antes).
- Ordem de cobrança: plano, leitura grátis, crédito avulso. Plano pago que acabou no mês não recebe grátis.
- `FREE_AI_MONTHLY_LIMIT` (padrão 5) vale por conta e por aparelho (`freeDevices/{hash}/months/{mês}`).
- `FREE_AI_MONTHLY_CEILING` (padrão 20000) é o teto mensal de leituras grátis de todos (`freeStats/{mês}`), para limitar o custo.
- Contas anônimas não compram, não usam código de acesso e não entram em família nem em agenda de outros.
- O código do aparelho pode ser falsificado por um app modificado. O teto mensal limita o prejuízo; o App Check do Firebase
  é o próximo passo se houver abuso.
- Nos emuladores a restrição para contas anônimas não é aplicada.

## Fluxo

```
Celular                                   Servidor (Cloud Functions)
───────                                   ──────────────────────────
captura foto / áudio / PDF / texto / formulário
        │  analyzeRecord({ kind, ... })
        ├──────────────────────────────▶  1. exige login (Firebase Auth)
        │                                 2. exige assinatura ativa (users/{uid}/billing/subscription)
        │                                 3. cota do plano no mês, ou crédito avulso (+ teto diário AI_DAILY_LIMIT, padrão 100)
        │                                 4. Gemini analisa e o resultado é revalidado
        │  ◀──────────────────────────────┤  devolve { extraction } — o conteúdo NÃO é gravado
revisão humana → salva localmente (SQLite/Drive)
```

### Tipos de registro aceitos por `analyzeRecord`

| kind | conteúdo | limite |
|---|---|---|
| `photo` | `mimeType` image/*, `dataBase64` | 7 MB |
| `audio` | `mimeType` audio/*, `dataBase64` | 7 MB e até 5 minutos |
| `document` | `mimeType` application/pdf ou image/*, `dataBase64` | 7 MB; PDF com até 10 páginas |
| `text` | `text` (texto livre digitado ou colado) | 8.000 caracteres |
| `manual` | `fields` { title, category, dueDate, amount, person, action, notes } | 8.000 caracteres |

Os limites de áudio (5 min) e PDF (10 páginas) foram aprovados em 17/12/2026 para manter a margem mínima de 100% em todos os planos. O servidor mede a duração do áudio (`music-metadata`) e conta as páginas do PDF (`pdf-lib`) antes de reservar a cota e antes de chamar a IA; se passar do limite, responde `invalid-argument` com `details.reason` igual a `audio-too-long`, `pdf-too-long` ou `unreadable-file` e nenhuma análise é descontada. No app, a gravação para sozinha em 5:00 e a tela de revisão mostra uma mensagem clara em português.

No `manual`, a IA confere e completa o que a pessoa digitou, com as mesmas regras (nunca inventa).

### Observações de um compromisso: `organizeNote`

Recebe `{ kind: 'text', text }` ou `{ kind: 'audio', mimeType, dataBase64 }`, mais `event: { title, dueDate, dueTime }`
como contexto, e devolve `{ note }`: o rascunho ou o ditado escrito com clareza (até 1.000 caracteres), ou `null` se a IA
não entendeu. Usa os mesmos limites, a mesma cota (uma análise por uso) e a mesma regra de não gravar o conteúdo.
A pessoa sempre pode escrever a observação sem a IA; as observações ficam só no celular (e no backup do Drive).

## Planos (aprovados em 17/12/2026)

| Plano | ID no Play Console | Tipo | Análises | Preço |
|---|---|---|---|---|
| Basic | `lifesnap_basic` | assinatura mensal | 100/mês | US$ 2,99 |
| Pleno | `lifesnap_pleno` | assinatura mensal | 300/mês | US$ 4,99 |
| Gold | `lifesnap_gold` | assinatura mensal | 750/mês | US$ 9,99 |
| Família | `lifesnap_familia` | assinatura mensal | 750/mês compartilhadas, até 4 pessoas | US$ 7,99 |
| Membro extra | `lifesnap_familia_membro` | complemento (add-on) da Família | +150/mês e +1 pessoa | US$ 1,99 |
| Avulsa | `lifesnap_avulsa_1` | produto único (consumível) | 1 análise | US$ 0,02 |
| Pacote avulso | `lifesnap_avulsa_10` | produto único (consumível) | 10 análises | US$ 0,15 |

Todos os planos com 7 dias grátis (oferta configurada no Play Console). Os preços ficam só no
Play Console; o servidor conhece apenas as cotas (`functions/src/plans.ts`).

- A cota é por mês do calendário (horário de Brasília) e recomeça no dia 1º.
- Quando a cota do mês acaba, o servidor usa os créditos avulsos; sem créditos, recusa com `monthly-limit`.
- Família: membros ativos de `families/{fid}` usam a cota do dono quando o app envia `fid` no `analyzeRecord`.
  Se a família tiver mais membros ativos do que o plano cobre, o servidor recusa com `family-full`.
  Os convites estão em `docs/technical-contracts.md` (Família v1.1). O app ainda não oferece o plano: para pôr à venda, tire o filtro de
  `SKUS_FOR_SALE` em `src/billing/playBilling.ts` depois de testar os convites em dois celulares.
- Se a chamada à IA falhar, a análise é devolvida (cota ou crédito).
- O servidor grava só a contagem de tokens por tipo de registro em `aiUsageStats/{mês}`, nunca o conteúdo,
  para medir o custo real por análise no painel.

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
| `PLAY_PACKAGE_NAME` | `lifesnap.apt` | nome do pacote Android |
| `PLAY_SUBSCRIPTION_PRODUCTS` | os 4 planos + `lifesnap_familia_membro` | IDs de assinatura aceitos, separados por vírgula |
| `PLAY_RTDN_TOPIC` | `play-billing` | tópico Pub/Sub das notificações da Play |
| `AI_DAILY_LIMIT` | `100` | teto de segurança por pessoa por dia, acima do uso normal de qualquer plano |
| `BILLING_MODE` | `play` | `disabled` só para desenvolvimento local (libera a IA sem assinatura) |

Passos no Google Play Console / Cloud:
1. Criar no Play Console as assinaturas e os produtos avulsos da tabela de planos abaixo, com os preços.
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

`SubscriptionScreen` conecta à Google Play, busca os planos (constante
`SUBSCRIPTION_SKUS` em `src/billing/playBilling.ts`) e mostra o preço que a Play devolve.
Se houver uma oferta configurada no Play Console (ex.: 7 dias grátis), ela é usada automaticamente.
Depois da compra, o token vai para `verifyPlaySubscription`; só com a resposta do servidor a compra é
finalizada (`finishTransaction`). "Restaurar compras" reenvia as compras ativas da conta Google.

Para testar de verdade é preciso publicar um build (faixa de teste interno) no Play Console com o
produto criado, e usar uma conta de testador de licença. Emulador sem Play Store mostra "Google Play indisponível".

## Pendente

- Captura real de foto, áudio e PDF no app (hoje a tela inicial ainda é demonstrativa).
- Login com conta Google em vez de anônimo, para a assinatura acompanhar o usuário entre aparelhos.
