# Edição do Aptoide (Android)

O Aptoide recusa um app com o Google Play Billing e não aceita AAB. Por isso existe uma segunda edição do mesmo app, com o mesmo
pacote (`lifesnap.apt`), escolhida no build por `LIFESNAP_STORE=aptoide`:

- sem `react-native-iap` e sem a permissão `com.android.vending.BILLING`;
- com o SDK `com.aptoide:android-aptoide-billing` (`android/app/src/aptoide/`, `src/billing/aptoideStore.ts`);
- compras conferidas e consumidas no servidor (`functions/src/aptoide.ts`, função `verifyAptoidePurchase`).

O Aptoide ainda não lançou assinatura com renovação automática. Lá cada plano é uma compra que vale 30 dias.

## Produtos a criar no Aptoide Connect (In-App Products)

| ID | O que é |
|---|---|
| `lifesnap_basic_30d` | Basic, 100 análises por mês, 30 dias |
| `lifesnap_pleno_30d` | Pleno, 300 análises por mês, 30 dias |
| `lifesnap_gold_30d` | Gold, 750 análises por mês, 30 dias |
| `lifesnap_avulsa_1` / `lifesnap_avulsa_10` | 1 / 10 análises avulsas |

O desenvolvedor fica com 75% da venda. O Família não está à venda, como na Google Play. Comprar de novo o mesmo plano soma 30 dias.

## Preparar (uma vez)

1. Aptoide Connect: assinatura anual ativa, app `lifesnap.apt` adicionado e propriedade comprovada.
2. GitHub › Settings › Secrets and variables › Actions › **Variables**: `APTOIDE_PUBLIC_KEY`, da aba Configuration do app no Aptoide Connect.
3. Servidor: segredo `APTOIDE_API_KEY` e deploy das functions e do hosting (docs/deploy-functions.md).

## Gerar e enviar

1. GitHub › Actions › **Aptoide release** › Run workflow. Saem dois arquivos:
   - **APK de teste**, assinado com a chave de upload, que já está no Firebase: o login com o Google funciona. Instale no celular e
     compre com a opção Sandbox do Aptoide (exige verificação em duas etapas na conta e o app Aptoide Wallet).
   - **AAB**, só para obter a assinatura da Google Play.
2. Play Console › Testar e lançar › **Teste interno** › criar versão › enviar o AAB › detalhes do arquivo › **Downloads** › baixar o APK
   universal assinado. Depois descarte o rascunho e apague o pacote. **Não lance essa versão na Google Play.**
3. Aptoide Connect: enviar esse APK. Todas as versões seguintes precisam da mesma assinatura.

A assinatura da Google Play permite trocar de loja sem desinstalar. O `versionCode` do Aptoide é 1000000 + número da execução, sempre
maior que o da Google Play, para uma loja não sobrescrever a outra. Voltar para a versão da Google Play exige desinstalar.

## Compilar no computador

Ao trocar de edição, apague `android/build/generated/autolinking` e use `--reset-cache` no Metro: os dois guardam a escolha anterior.
