# LifeSnap no iPhone

O app compila para iPhone, mas **nunca foi aberto em um aparelho**. A verificação "iOS check" só
prova que ele compila para o simulador.

## Diferenças em relação ao Android

| No Android | No iPhone, por enquanto |
|---|---|
| Receber pelo "Compartilhar" (WhatsApp) | Não existe: precisa de uma extensão de compartilhamento |
| Widget "Hoje no LifeSnap" | Não existe: precisa de um widget nativo |
| Assinatura e análises avulsas | Não são vendidas: o servidor só confere compras do Google Play |
| Entrar com o Google | Só com o cliente OAuth do iPhone (abaixo) |
| Até 200 avisos agendados | Até 60 (o iOS guarda no máximo 64) |

## Para ligar o login com o Google

1. No console do Firebase, adicionar um app iOS com o ID de pacote `lifesnap.apt`.
2. Definir a variável `GOOGLE_IOS_CLIENT_ID` no build com o `CLIENT_ID` desse app.
3. Acrescentar em `Info.plist` um `CFBundleURLTypes` com o `REVERSED_CLIENT_ID`.

Sem isso o app não passa da tela de entrada: o login é obrigatório e o botão do Google mostra um erro.

## Antes de ir para a App Store

- Conta paga no Apple Developer Program e um iPhone para testar.
- "Entrar com a Apple", que a Apple exige de quem oferece login com o Google.
- Planos pela compra da Apple, com conferência no servidor. O código de acesso que libera a IA
  provavelmente não passa na revisão da Apple.
- Extensão de compartilhamento e widget, se fizerem falta.
