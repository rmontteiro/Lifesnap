# Extração com Google Gemini

Decisão (B3, provedor de IA): Robson escolheu em 2026-12-16 usar uma IA Google de baixo custo via API.
O backend (`functions/src/extractor.ts`) usa o **Gemini Developer API** com o SDK oficial `@google/genai`.

## Modelo padrão

`gemini-3.1-flash-lite`, configurável pelo parâmetro `GEMINI_MODEL`.

Preços do tier pago (Standard), por 1 milhão de tokens, conforme a [página oficial](https://ai.google.dev/gemini-api/docs/pricing) em 16/12/2026:

| Modelo | Entrada texto/imagem | Entrada áudio | Saída |
|---|---|---|---|
| gemini-3.1-flash-lite (padrão) | US$ 0,25 | US$ 0,50 | US$ 1,50 |
| gemini-2.5-flash-lite (mais barato, geração anterior) | US$ 0,10 | US$ 0,30 | US$ 0,40 |
| gemini-3.5-flash-lite (mais novo) | US$ 0,30 | US$ 0,30 | US$ 2,50 |

Uma foto de documento custa da ordem de 1–2 mil tokens de entrada e ~200 de saída: menos de US$ 0,001 por extração.

## ⚠️ Privacidade (relacionado a B4)

No **tier gratuito** o Google pode usar o conteúdo enviado para melhorar seus produtos. No **tier pago** não.
Antes de enviar qualquer documento real (contas, receitas, dados de crianças), ative o faturamento no projeto
do Google AI Studio/Cloud. Com dados fictícios o tier gratuito serve para testes.

## Como configurar

1. Crie uma chave em https://aistudio.google.com/apikey.
2. Produção: `firebase functions:secrets:set GEMINI_API_KEY`
3. Emulador local (opcional): crie `functions/.secret.local` com `GEMINI_API_KEY=...` (o arquivo está no `.gitignore`).
4. Opcional: troque o modelo com `GEMINI_MODEL=gemini-2.5-flash-lite` em `functions/.env`.

Sem chave configurada o backend não faz nenhuma chamada externa e devolve campos vazios para preenchimento manual
(é assim que os testes rodam).

## Fluxo

`extractDemo({ fid, did, text? })`:
- com `text`: o documento digitado é enviado ao Gemini (até 8.000 caracteres);
- sem `text`: lê `families/{fid}/documents/{did}/original` do Storage (imagem, PDF ou áudio, até 15 MB);
- a resposta é JSON com schema fixo, revalidada campo a campo: qualquer valor inválido vira `missing`, nunca é "consertado".
- O conteúdo do documento nunca é logado.

## Pendências

- O app ainda não faz upload do arquivo para o Storage (as regras bloqueiam escrita direta do cliente);
  falta uma callable/URL assinada de upload para fotos e áudios chegarem ao Gemini.
