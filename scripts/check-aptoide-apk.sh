#!/usr/bin/env bash
# Aptoide refuses an app that carries Google Play Billing: fails when the APK still has any of it.
set -euo pipefail
apk="$1"
aapt2="$(ls "$ANDROID_HOME"/build-tools/*/aapt2 | sort -V | tail -1)"
permissions="$("$aapt2" dump permissions "$apk")"
echo "$permissions"
if grep -q 'com.android.vending.BILLING' <<<"$permissions"; then echo "::error::O APK ainda pede com.android.vending.BILLING"; exit 1; fi
if grep -q 'READ_PHONE_STATE' <<<"$permissions"; then echo "::error::O APK pede para ler dados do telefone"; exit 1; fi
grep -q 'com.appcoins.BILLING' <<<"$permissions" || { echo "::error::Falta a cobrança do Aptoide"; exit 1; }
dex="$(mktemp -d)"
unzip -q "$apk" 'classes*.dex' -d "$dex"
if grep -l -a 'Lcom/android/billingclient/' "$dex"/*.dex; then echo "::error::O APK ainda traz a biblioteca do Google Play Billing"; exit 1; fi
grep -l -a 'Lcom/lifesnapmobile/store/AptoideBillingModule;' "$dex"/*.dex >/dev/null || { echo "::error::Falta o módulo de cobrança do Aptoide"; exit 1; }
echo "Sem Google Play Billing; cobrança do Aptoide presente."
