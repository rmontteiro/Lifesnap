# LifeSnap — relatório de implementação e validação v0.5

**Data:** 03/12/2026  
**Base:** branch `codex/initial-emulator-scaffold`, scaffold v0.4  
**Uso:** scaffold local de desenvolvimento; sem deploy  
**Dados/serviços:** fixtures fictícias, Firebase Emulator Suite e extrator determinístico; sem provedor real de IA e sem serviço pago.

## Resumo para revisão

Esta versão endereça os pontos N1/N2/N3/P1/P2 da revisão Claude v0.3:

- A confirmação só cria evento com `assigneeUid` informado e validado no servidor, na mesma família, ativo e com papel aceito, dentro da transação. A lista de membros retorna somente membros ativos.
- Conflito de estado/geração retorna `aborted` com instrução para recarregar e tentar novamente.
- A transação de exclusão grava uma tarefa durável em `deletionJobs/{did}` junto com o estado `deleting`. O gatilho processa a cascata; a função agendada percorre tarefas pendentes/retentáveis e leases vencidos.
- Falha mantém a tarefa e o documento com estado de limpeza observável (`retrying`), número de tentativas, próxima tentativa e código sanitizado. A listagem retorna `cleanupStatus` para a interface poder informar “exclusão em andamento”. Sucesso apaga Storage no prefixo do documento e as árvores Firestore do documento/evento.
- O teste de autorização chama os cinco callables reais com identidades fictícias: não autenticado, membro revogado, membro inexistente e usuário ativo de outra família.

## Resultado da validação final

Executado em Node.js 22.23.5, projeto Firebase `demo-lifesnap`, com os emuladores Auth, Functions, Firestore, Storage e Pub/Sub. Os testes não usam contas nem documentos reais.

| Comando | Resultado |
| --- | --- |
| `npm run build` | exit 0 |
| `npm run test:unit` | 6 aprovados, 0 falhas |
| `npm run test:rules` | 5 aprovados, 0 falhas |
| `npm run test:functions` | 12 aprovados, 0 falhas |
| **Total** | **23 testes aprovados, 0 falhas** |

Os 12 testes integrados incluem entrega do gatilho `cleanupDeletedDocument` ao excluir via callable, verificação da remoção de Storage e documentos Firestore aninhados, falha sintética de Storage persistida como retentável, varredura agendada que completa a limpeza, validação do responsável, conflito `aborted` e filtro em todos os callables.

## Saída original e falhas da execução

O arquivo `2026-12-03_ChatGPT_LifeSnap_Saida_Testes_v0.5.txt` contém os logs capturados das execuções finais (`build`, `unit`, `rules`, `functions`) e a falha observada antes da execução final.

Na primeira execução integrada com o Firebase CLI sem alteração local, o runtime Functions falhou ao abrir socket Unix, com `listen EPERM` em `/tmp/fire_emu_...sock`. A tentativa inicial ficou 10/12; após corrigir as expectativas dos testes concorrentes para permitir tanto o estado `deleting` quanto uma cascata já concluída, a nova tentativa sem adaptação ficou 11/12: o teste do gatilho expirou porque o runtime não iniciou. Não omitimos essas falhas.

Para exercitar o gatilho real dentro deste ambiente restrito, foi feita uma alteração **somente local** no pacote instalado `node_modules/firebase-tools/lib/emulator/functionsEmulator.js`: o transporte IPC por socket Unix foi substituído por TCP para o runtime do emulador. A alteração não está nos fontes do projeto nem no pacote de revisão. Com o Functions, Firestore, Eventarc, Storage e Pub/Sub emulados, o teste observou `Beginning execution` e `Finished` para `cleanupDeletedDocument`, e o conjunto integrado final passou 12/12. Isso prova o fluxo no emulador com esse adaptador local, mas o comando padrão ainda pode falhar em ambientes com a mesma restrição; a validação deve ser repetida em ambiente normal sem o patch.

As regras Firestore/Storage testam regras com o Rules Unit Testing SDK. Os callables usam `.run()` com contexto de autenticação sintético; não se verificou token JWT nem transporte HTTP real do Firebase Auth.

## Limites e decisões ainda abertas

- Sem deploy, cliente Expo, dados reais, provedor de IA, integração paga ou segredos.
- Não afirmar exclusão/privacidade como garantia de produto ainda: este teste cobre o esquema Firestore/Storage conhecido no scaffold. Cache local, backups, logs, derivados futuros, EXIF, exportação e dados fora desse prefixo não são abrangidos.
- A fila agendada é limitada a 100 tarefas por ciclo e é sequencial; capacidade/ordenação e índice em produção ainda precisam ser avaliados.
- JWT real, revogação com tela aberta, logs com sentinelas, EXIF/upload, convites e exclusão completa da família ainda precisam de testes.
- B3 (provedor/termos/retenção/transferência) e B4 (dados de menores/saúde/base legal/minimização) continuam decisões do responsável do produto.

## Arquivos de código alterados nesta versão

`functions/src/lifecycle.ts`, `functions/src/index.ts`, `tests/functions.integration.test.mjs`, `firebase.json` e `package.json`. Relatórios e logs acompanham o pacote publicado no Drive.
