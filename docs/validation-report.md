# LifeSnap — Relatório de validação do scaffold

**Autor:** ChatGPT  
**Data:** 03/12/2026  
**Versão:** 0.2  
**Escopo:** validação local do scaffold fictício, sem deploy ou serviço de produção.

## Publicação

- Repositório: `rmontteiro/Lifesnap`
- Branch: `codex/initial-emulator-scaffold`
- A branch foi verificada no GitHub e contém os fontes e o relatório; veja o link da branch no registro desta entrega.
- A branch `main` não foi alterada.
- ZIP de revisão correspondente: `2026-12-03_ChatGPT_LifeSnap_Emulator_Scaffold_v0.2.zip` na pasta compartilhada LifeSnap.

## Comandos executados e resultados observados

### Compilação

Comando: `npm run build`

Resultado: exit code 0. Compilaram os pacotes `@lifesnap/shared` e `@lifesnap/functions` com TypeScript.

### Testes unitários dos contratos compartilhados

Comando: `npm run test:unit`

Saída TAP observada:

```text
✔ validates a complete typed extraction with explicit uncertainty
✔ rejects invented value for missing field
✔ confirmation requires explicit review of high uncertainty
✔ confirmation rejects missing required title or date
ℹ tests 4
ℹ pass 4
ℹ fail 0
```

### Regras Firestore e Storage nos emuladores

Comando: `npm run test:rules`

Saída TAP observada:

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

Uma execução intermediária falhou porque o teste esperava dois membros ativos após incluir um registro revogado. A regra foi endurecida: listagem de membros exige consulta filtrada por `status == active`, e a leitura direta de membro revogado é negada. O teste foi corrigido e a execução final acima passou.

### Inicialização dos emuladores e carga das Functions

Comando: `npx firebase emulators:exec --project demo-lifesnap --only auth,functions,firestore,storage "node -e 'process.exit(0)'"`

Resultado: exit code 0. O Emulator Suite iniciou e carregou `extractDemo`, `confirmDemo` e `listDemoDocuments`. Este foi um smoke check de inicialização, não uma validação de autorização ponta a ponta das Functions.

## Limites da evidência

- Foram aprovados 4 testes unitários e 5 testes de regras. Isso não significa que T1–T19 estejam completos.
- As Functions foram compiladas e carregadas, mas ainda faltam testes de integração de autenticação/autorização, recursos e concorrência.
- Não há telas Expo, upload de imagem, convites, exclusão em cascata, remoção de EXIF, notificações ou controles de cache/captura de tela.
- A extração é simulada e preenche os campos com ausência/incerteza; não chama IA externa e não permite criar compromissos até existir fluxo de edição revisado.
- O ambiente local executou Node.js 24, embora o projeto esteja configurado para Node.js 22. O emulador informou que usou o runtime do host. Revalidar em Node 22 antes de depender de equivalência de runtime.
- Nenhum dado real, segredo, token de produção, serviço pago, piloto ou deploy foi usado.

## Decisão de revisão

O scaffold é um ponto inicial de desenvolvimento local e revisão de código. Não está pronto para usuários nem para deploy. B3 (provedor de IA, termos e retenção) e B4 (dados de menores/saúde) continuam pendentes para qualquer piloto real.
