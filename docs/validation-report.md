# LifeSnap — Relatório de validação do scaffold

**Autor:** ChatGPT  
**Data:** 03/12/2026  
**Versão:** 0.3  
**Escopo:** correções C1–C3 da revisão Claude v0.1, testadas em ambiente local fictício, sem deploy.

## Correções revisadas

- A confirmação compara a lista recebida com o conjunto exato dos campos de incerteza `high`; entradas extras, duplicadas ou incompletas são rejeitadas.
- O evento é construído no servidor com os valores validados da extração armazenada, incluindo título, categoria, data, fuso da família, valor, moeda, dica de responsável e ação. Valores não são aceitos do cliente nesta chamada.
- Extração, confirmação e início da exclusão são transações que revalidam família ativa, membro ativo, estado do documento e geração esperada. A exclusão incrementa a geração e marca evento existente como `deleting` atomicamente.

## Comandos e resultados observados

### Compilação

Comando: `npm run build`  
Resultado: exit code 0; compilação TypeScript de `@lifesnap/shared` e `@lifesnap/functions`.

### Testes unitários compartilhados

Comando: `npm run test:unit`

```text
✔ validates a complete typed extraction with explicit uncertainty
✔ rejects invented value for missing field
✔ confirmation requires explicit review of high uncertainty
✔ confirmation rejects missing required title or date
✔ confirmation rejects unknown, duplicate, or incomplete uncertainty review entries
✔ confirmed event copies validated values from extraction
ℹ tests 6
ℹ pass 6
ℹ fail 0
```

### Regras Firestore e Storage

Comando: `npm run test:rules`

```text
✔ active member can read own active family and list own members
✔ unauthenticated, cross-family, revoked, missing-member, and inactive-family access is denied
✔ sensitive documents and events deny direct get and list even to active members
✔ all direct writes and undeclared paths are denied
✔ Storage direct upload is denied for an authenticated family member
ℹ tests 5
ℹ pass 5
ℹ fail 0
```

### Transações das Functions no Firestore Emulator

Comando: `npm run test:functions`

```text
✔ confirmation rejects extra or incomplete review fields and creates no event
✔ confirmation creates a populated event from validated extraction values
✔ stale extraction generation cannot overwrite a document marked deleting
✔ deletion wins safely when extraction and deletion transactions race
✔ deletion racing confirmation cannot leave a visible confirmed event
ℹ tests 5
ℹ pass 5
ℹ fail 0
```

Total final: 16 testes aprovados; 0 falhas, além da compilação.

A primeira execução da integração falhou porque o teste e o workspace de Functions carregavam versões diferentes do Firebase Admin/Firestore, e o SDK rejeitou as referências do teste na transação. A dependência foi deduplicada para a mesma versão; as cinco integrações foram executadas novamente e passaram. Uma execução inicial anterior das regras também encontrou uma listagem sem filtro de membros revogados; a regra e o teste foram endurecidos e a execução final passou.

## Limites da evidência

- Os cinco testes de integração chamam os mesmos helpers transacionais usados pelas callable Functions, mas não validam o wrapper HTTP callable nem a verificação de token Firebase Auth ponta a ponta.
- Isso não completa T1–T19. Convites, cleanup assíncrono completo, upload/EXIF, notificações, cache/telas e testes de logs continuam pendentes.
- A extração demo deixa título e data ausentes; portanto, não cria compromissos. O teste de evento usa extração sintética válida, sem documento real.
- O endpoint demo de exclusão marca o documento/evento e aumenta `generation`; não remove ainda os arquivos e dados em cascata.
- O host usa Node.js 24, enquanto as Functions estão configuradas para Node.js 22; o emulador executou no runtime do host. Revalidar sob Node 22.
- Nenhum dado real, token, serviço pago, projeto Firebase de produção ou piloto foi usado.

O scaffold segue destinado a desenvolvimento local e revisão, não a usuários ou deploy. B3 (provedor/termos/retenção de IA) e B4 (menores e saúde) permanecem pendentes para piloto real.
