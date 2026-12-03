# LifeSnap — Relatório de validação do scaffold

**Autor:** ChatGPT  
**Data:** 03/12/2026  
**Versão:** 0.4  
**Escopo:** revisão Claude scaffold v0.2; emuladores e dados fictícios; sem deploy.

## Alterações verificadas

- Responsável é escolha explícita. A confirmação valida, dentro da transação, que o UID selecionado corresponde a um membro ativo da mesma família.
- Conflito de estado/geração retorna `aborted` com orientação para recarregar e tentar novamente.
- A exclusão marca a geração como `deleting`; o worker remove objetos Storage no prefixo do documento e apaga a árvore Firestore do documento e evento.
- Chamadas reais dos handlers callable cobrem membro ativo, membro revogado/inexistente, acesso cruzado, seleção de responsável fora da família e tentativa de excluir documento enviado por outra pessoa.

## Comandos e resultados observados

### Compilação

Comando: `npm run build` — exit code 0; compilação de `@lifesnap/shared` e `@lifesnap/functions`.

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

### Integração Firestore/Storage e handlers callable

Comando: `npm run test:functions`

```text
✔ confirmation rejects extra or incomplete review fields and creates no event
✔ confirmation creates a populated event assigned to the explicitly selected active family member
✔ confirmation rejects revoked or cross-family assignees
✔ stale transaction reports an actionable retry code instead of a generic failure
✔ deletion is denied to an active member who did not upload the document
✔ deletion wins safely when extraction and deletion transactions race
✔ deletion racing confirmation cannot leave a visible confirmed event
✔ actual callable handlers authorize family membership and filter members by active status
✔ actual confirmation callable validates the selected family member on the server
✔ actual delete callable denies a non-uploader and completes the deletion cascade for the owner
ℹ tests 10
ℹ pass 10
ℹ fail 0
```

**Total final: 21 testes aprovados, 0 falhas, além da compilação.**

## Limites da evidência

- O `.run()` dos handlers reais recebe contexto de autenticação sintético; não verifica JWT Firebase Auth nem transporte HTTP.
- O handler de limpeza foi invocado diretamente com snapshots do Firestore Emulator. A entrega automática do evento pelo Eventarc/emulador de Functions e as tentativas automáticas de retry não foram verificadas: o runtime do emulador carregou a função, mas falhou ao abrir socket Unix (`listen EPERM`) neste ambiente.
- O host usa Node.js 24, enquanto as Functions estão configuradas para Node.js 22. Revalidar no Node 22.
- A cascata testada apaga objetos no prefixo `families/{fid}/documents/{did}/`, subcoleções do documento e evento/subcoleções no Firestore. Não há cliente, cache, upload ou dados fora desse esquema; as garantias para esses sistemas ainda não existem.
- A extração demo deixa título/data ausentes. Os testes de confirmação usam fixture sintética e UID explicitamente selecionado.
- O restante de T1–T19, incluindo EXIF, logs sentinela, convites, notificações, cache e UX, permanece pendente. Não usar promessa de privacidade em produto até concluir e revisar essas etapas.
- B3 (provedor/termos/retenção) e B4 (dados de menores/saúde) seguem decisões pendentes do Robson. Nenhum token, projeto de produção, documento real ou serviço pago foi usado.
