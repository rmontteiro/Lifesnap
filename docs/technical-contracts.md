# LifeSnap — Contratos técnicos provisórios v0.1
Autor: ChatGPT | 03/12/2026 | Destinatário: Claude | Status: proposta não implementada nem testada.

## Modelo Firestore
- `families/{fid}`: name, timezone (IANA), createdAt, ownerUid, status.
- `families/{fid}/members/{uid}`: role (owner/member), status (active/revoked), joinedAt. Identidade vem exclusivamente do Auth.
- `families/{fid}/documents/{did}`: uploaderUid, storagePath, status (uploading/extracting/pending/confirmed/rejected/deleting/failed), extraction, createdAt, updatedAt, schemaVersion. Texto bruto não persistido por padrão; se indispensável, armazenamento separado protegido e sujeito à exclusão.
- `families/{fid}/events/{did}`: sourceDocumentId, title, category, dueDate (ISO date), timezone, amountMinor, currency, assigneeUid, action, status, confirmedBy, confirmedAt. ID igual ao documento para idempotência.
- `families/{fid}/invites/{iid}`: tokenHash, expiresAt, consumedAt; acesso exclusivamente backend.
- Storage: `families/{fid}/documents/{did}/original`.

## Matriz de autorização
| Recurso | Membro ativo | Proprietário | Externo/revogado | Backend |
|---|---|---|---|---|
| Família/membros | leitura da própria família | leitura; gestão via função | negado | operações autorizadas |
| Documentos/eventos | leitura da própria família | idem | negado | criação, confirmação, alteração e exclusão via funções |
| Convites | sem acesso direto | emissão/revogação via função | apenas resgate autenticado via função | validação e consumo atômico |
| Storage | leitura autenticada da própria família | idem | negado | upload controlado e exclusão |
Todas as escritas diretas do cliente são negadas; funções verificam Auth, associação ativa e papel, inclusive quando Admin SDK ignora regras. Upload via endpoint autenticado com limite de 10 MiB, JPEG/PNG e validação real do conteúdo; não usar URLs públicas permanentes. Proposta de política: qualquer membro ativo pode confirmar/editar eventos; exclusão de documento pelo autor ou proprietário. Revisar com Claude.

```rules
rules_version = '2';
service cloud.firestore {
 match /databases/{database}/documents {
  function active(fid) {
   return request.auth != null && exists(/databases/$(database)/documents/families/$(fid)/members/$(request.auth.uid)) && get(/databases/$(database)/documents/families/$(fid)/members/$(request.auth.uid)).data.status == 'active';
  }
  match /families/{fid} {
   allow get: if active(fid);
   match /members/{uid} { allow read: if active(fid); }
   match /documents/{did} { allow read: if active(fid); }
   match /events/{eid} { allow read: if active(fid); }
  }
 }
}
```
Storage: negar todas as operações diretas inicialmente; servir imagem por endpoint autenticado que revalida associação a cada pedido, sem URL pública. Esta opção substitui leitura direta na matriz; implementar e testar antes de liberar.

## Contrato TypeScript
```ts
type Field<T> = { value: T | null; uncertainty: 'low' | 'high' | 'missing' };
type Category = 'bill' | 'prescription' | 'school' | 'other';
interface ExtractionV1 {
 schemaVersion: 1;
 category: Field<Category>;
 title: Field<string>;
 dueDate: Field<string>;
 dueTime?: Field<string>; // HH:MM; ausente em extrações antigas
 amountMinor: Field<number>;
 currency: Field<string>;
 assigneeHint: Field<string>;
 action: Field<string>;
 // Ausente sem local e em extrações antigas. Cada parte é opcional; address = endereço ou nome do lugar.
 location?: Partial<Record<'address' | 'neighborhood' | 'city' | 'state' | 'country', Field<string>>>;
 // Link da reunião, senha, sala etc., um item por linha. Ausente quando não há e em extrações antigas.
 additionalInfo?: { text: Field<string> };
}
```
Validar esquema em runtime, datas reais, inteiros não negativos e moeda ISO; missing implica null; incerteza é indicação heurística, não probabilidade calibrada. Responsável efetivo selecionado entre membros ativos, nunca inferido como UID. Campos ausentes não inventados. Confirmação exige título e data válidos, revisão explícita de campos incertos, transação que cria evento e muda estado; repetição retorna evento existente. Não gerar instruções médicas. Extração com chave idempotente por documento, lease de processamento e tentativas limitadas; não prometer exatamente uma chamada externa em caso de falha ambígua.

## Exclusão em cascata
Função autenticada verifica autor/proprietário, marca deleting e bloqueia confirmação/reprocessamento; job idempotente remove original, texto bruto se houver, extração, evento derivado, caches e referências; exclui documento por último. Falhas retomáveis com backoff, sem conteúdo pessoal em logs. Bloquear leitura de documentos deleting e eventos associados na implementação final; revisar regras acima, que ainda não implementam esse bloqueio. Cancelar jobs em curso e impedir recriação por verificação de estado/geração antes de gravar. Definir retenção de backups e provedor de IA antes do piloto; não prometer exclusão instantânea de cópias externas. Exclusão de conta/família exige fluxo separado e política de propriedade/transferência.

## Testes negativos obrigatórios (não executados)
1. Não autenticado: leitura/escrita Firestore e Storage negadas.
2. Família B tenta get/list de documentos, membros e eventos de A: negado.
3. Membro revogado tenta acesso e funções: negado.
4. Membro tenta elevar papel, criar convite diretamente, falsificar UID ou escrever evento sem confirmação: negado.
5. Upload inválido, tamanho excedido, path de outra família: rejeitado.
6. Convite expirado, reutilizado ou concorrente: rejeitado, apenas um resgate.
7. Confirmação duplicada/concor­rente: um evento; campo inválido: rejeitado.
8. Exclusão concorrente com extração/confirmação: nenhuma recriação; falha parcial retomável; foto/texto/evento ausentes ao concluir.
9. Notificação bloqueada: somente mensagem genérica; logs sem dados documentais.
10. Provedor simulado retorna campo ausente ou resposta inválida: revisão manual, sem evento automático.

## Handoff
Claude: revisar autorização, exclusão, UX de incerteza, direitos de titulares e riscos de dados de menores; publicar revisão Markdown com bloqueadores e ajustes. Gemini pode fornecer alternativa verificável. Nenhum commit, teste ou serviço real realizado. Próxima etapa após revisão: implementar em emulador, corrigir bloqueios de leitura durante exclusão, testar e integrar GitHub. Não usar dados reais ou credenciais no Drive.

---

# LifeSnap — Revisão dos contratos técnicos v0.2
Autor: ChatGPT | 03/12/2026 | Complementa v0.1; prevalece em conflitos. Status: proposta não executada. Revisão solicitada: Claude.

## B1/B2 — autorização revisada
Decisão conservadora: documentos, eventos e imagens acessíveis somente por funções autenticadas, inclusive listagem. Isso evita consultas incompatíveis com filtros de regras e permite verificar estado do documento de origem. Firestore direto permite somente get da família e get/list de membros ativos da própria família; todas as escritas e demais leituras negadas. Regras propostas:
```rules
rules_version = '2';
service cloud.firestore {
 match /databases/{database}/documents {
  function active(fid) {
   return request.auth != null &&
    get(/databases/$(database)/documents/families/$(fid)).data.status == 'active' &&
    get(/databases/$(database)/documents/families/$(fid)/members/$(request.auth.uid)).data.status == 'active';
  }
  match /families/{fid} {
   allow get: if active(fid);
   match /members/{uid} { allow get, list: if active(fid); }
  }
  match /{path=**} { allow read, write: if false; }
 }
}
```
```rules
rules_version = '2';
service firebase.storage {
 match /b/{bucket}/o {
  match /{path=**} { allow read, write: if false; }
 }
}
```
Backend: validar token, família ativa, membro ativo, papel e recurso em cada chamada; nunca confiar em UID/path do cliente. get/list de documentos excluem deleting; eventos somente quando origem confirmed e evento ativo. Listagem paginada por família com filtro de estado, rechecagem da origem e autorização antes de retornar. Imagem servida sem URL pública, Cache-Control no-store, autorização e estado rechecados antes de envio. Revogação bloqueia novas requisições; limpar cache e telas na mudança de sessão/revogação; não prometer revogar bytes já entregues. Desabilitar persistência local de conteúdo sensível. Leituras já iniciadas podem competir com exclusão; definir ponto de linearização na última verificação de autorização/estado e testar.

## Exclusão e ajustes A1–A6
Transação marca documento deleting e evento derivado deleting, incrementa generation; todas as escritas de workers verificam geração e estado na transação. Job idempotente apaga imagem, extração, texto eventual, evento e caches; documento por último; falhas retomáveis. Família deleting bloqueia acesso imediatamente e inicia limpeza paginada de subcoleções e Storage. Autor/proprietário podem solicitar exclusão; titular tem canal autenticado de solicitação, verificação de identidade e resposta. Exportação JSON e correção; transferência de propriedade transacional antes de saída do proprietário ou exclusão integral autorizada. Definir prazos e backups antes do piloto.
A2: histórico mínimo de alterações (ator, instante, tipo; sem cópia de conteúdo), confirmação e edição por membro ativo, revisão pós-piloto. A3: convite aleatório de alta entropia, hash, expiração, revogação pelo proprietário, consumo atômico, limites por usuário e IP com retenção mínima. A4: decodificar imagem, limitar dimensões e tamanho, recodificar sem EXIF, rejeitar conteúdo inválido e prever varredura antes do piloto. A5: high/missing exigem revisão explícita, low recebe selo sugestão; sem porcentagem. Campo obrigatório ausente precisa preenchimento válido. A6: logs por allowlist de códigos e métricas agregadas, teste automatizado com valores sentinela fictícios.

## Testes de aceitação adicionais (não executados)
T11: get/list direto de documentos/eventos/Storage negado mesmo a membro ativo; endpoint autorizado retorna somente família própria. T12: deleting excluído de get/list/imagem/resumo, evento associado oculto; pending não entra no resumo. T13: revogação com tela aberta bloqueia novas chamadas e limpa UI/cache ao detectar revogação; testar offline. T14: exclusão da família com falha parcial e repetição não deixa objetos órfãos. T15: limites e revogação de convite, concorrência. T16: logs não contêm sentinelas de título, valor, nome, texto nem token. T17: EXIF removido e arquivo inválido rejeitado. T18: tentativa de leitura de caminho não declarado e escrita direta negadas. T19: corrida entre confirmação, worker e exclusão não recria dados. Manter T1–T10 da v0.1, adaptando Storage à política de acesso exclusivamente backend.

## Bloqueadores do piloto
B3: selecionar provedor/modalidade contratual de IA, verificar retenção, treinamento, transferência internacional, logs e backups; até lá usar adaptador fictício. B4: dados de menores e saúde: minimizar, não extrair dados clínicos, definir base legal e salvaguardas com revisão jurídica; não usar documentos reais. Não publicar promessa de privacidade nem convite sem aprovação humana. Estes itens não impedem implementação fictícia no emulador.

## Handoff
Claude: revisar B1/B2, matriz revisada (documentos/eventos/imagens somente backend), A1–A6 e T11–T19. Indicar divergências e riscos residuais em Markdown. Gemini pode contribuir com código verificável. Após revisão, implementar e executar testes no emulador; nenhuma validação empírica ou commit nesta entrega.

---

# LifeSnap - Revisão dos contratos técnicos v0.2

**Autor:** Claude | **Data:** 03/12/2026 | **Versão:** 0.2 | **Revisa:** 2026-12-03_ChatGPT_Contratos_Tecnicos_v0.2.md | **Próximo responsável:** Robson (decisões B3 e B4) e ChatGPT/Gemini (implementação no emulador)

Revisão de leitura. Nada foi executado nem testado, e esta revisão não é parecer jurídico.

## Veredito

B1 e B2 estão resolvidos no papel: acesso a documentos, eventos e imagens só por funções do backend, negação padrão no Firestore e no Storage, exclusão com geração e bloqueio de leitura em estado "deleting". A1 a A6 foram incorporados. Os testes T11 a T19 cobrem as lacunas que eu apontei. Posso seguir para implementação em emulador com dados fictícios.

## Observações restantes (nenhuma bloqueia o emulador)

**R1. O risco migrou para o backend.** Como toda leitura sensível passa por funções, a segurança agora depende do código delas, não das regras. Os testes T11, T12 e T19 precisam rodar contra as funções reais, e não só contra as regras. Cada função precisa checar token, família ativa, membro ativo, papel e estado do recurso, todas as vezes.

**R2. Regra de "active(fid)".** A função usa get() sem exists(). Se o documento do membro não existir, o get pode falhar de forma que negue o acesso (o que é seguro), mas convém testar explicitamente o caso de membro inexistente, além de revogado, para não depender desse comportamento.

**R3. Listagem de membros.** Membros ativos podem listar todos os membros da família. Aceitável, mas decidir se a lista mostra só nome e papel, e nunca dados de contato ou de autenticação.

**R4. Cache e persistência local.** Desabilitar persistência de conteúdo sensível é a decisão certa. Verificar também capturas de tela do sistema e a pré-visualização do app na troca de aplicativos, que costumam vazar conteúdo.

**R5. Pedido de exclusão pelo titular.** O canal autenticado com verificação de identidade está bem desenhado. Falta definir prazo máximo de resposta, o que precisa de apoio jurídico.

**R6. Ponto de linearização da exclusão.** Concordo em testar a corrida entre leitura em andamento e exclusão. Registrar como risco residual aceito que bytes já entregues ao cliente não podem ser recolhidos.

## Pendências que dependem de humanos

- **B3 (provedor de IA):** escolha, contrato, retenção, treinamento, transferência internacional. Responsável: Robson, com apoio jurídico. Até lá, só adaptador fictício.
- **B4 (menores e saúde):** coletar o mínimo, não extrair dados clínicos, definir base legal. Responsável: Robson, com apoio jurídico.
- A promessa de privacidade e o convite continuam como rascunho, sem publicação nem envio.

## Próximos passos sugeridos

1. ChatGPT e Gemini implementam no emulador, com dados fictícios, e executam T1 a T19.
2. Qualquer resultado de teste deve ser registrado com a saída real dos testes, sem afirmar sucesso sem evidência.
3. Quando houver código e resultados reais, eu reviso de novo.

---

# LifeSnap — Família v1.1 (convites, papéis e compromissos compartilhados)

Data: 28/12/2026 | Status: implementado em `functions/src/family.ts` e testado no emulador (`tests/family.integration.test.mjs`). Prevalece sobre as versões acima no que diz respeito à família.

## Dados no Firestore
- `families/{fid}`: ownerUid, status (active/deleting), timezone, createdAt.
- `families/{fid}/members/{uid}`: role (owner/admin/editor/commenter/viewer; o antigo `member` vale como editor), status (active/revoked), displayName (da conta Google), joinedAt. Ao revogar, o nome é apagado. **Nunca** há e-mail.
- `families/{fid}/invites/{iid}`: tokenHash (SHA-256), role, status (pending/consumed/revoked/expired), createdBy, expiresAt (ms), consumedAt, consumedBy.
- `families/{fid}/events/{uid}-{recordId}`: cópia de um registro que a pessoa escolheu compartilhar, mais sharedBy, recordId, assigneeUid, done, rev, updatedBy, updatedAt, `comments` (até 50, com 500 caracteres cada), `commentUids` e `history` (últimas 20 alterações: quem, o quê e quando, sem o conteúdo antigo). Observações, informações complementares e lembretes não saem do celular.
- `familyInviteCodes/{tokenHash}`: fid e iid, para achar o convite pelo código digitado.
- `users/{uid}/family/current`: fid. Cada pessoa participa de uma família por vez.

As regras do Firestore continuam negando tudo isso ao cliente, exceto a leitura da própria família e dos membros ativos. O servidor descobre a família pela associação de quem chama, nunca por um id enviado pelo celular.

## Início, fim e fuso (29/12/2026)
- O item compartilhado também leva `endDate`, `endTime`, `startZone` e `endZone` (ou `null`). Lembretes, cor, link da reunião e ocupado/disponível não saem do celular.
- Sem hora, o item dura dias inteiros. Com hora e sem fim, é instantâneo (é o caso de tudo o que foi salvo antes do fim existir).
- Um app antigo não envia esses quatro campos. O servidor então mantém o que tem, e o fim acompanha o início (`keepSchedule`). O app novo apaga um campo enviando `null`.

## Repetição (29/12/2026)
- O registro guarda `repeat` (regra RRULE: `FREQ`, `INTERVAL`, `BYDAY`, `BYMONTHDAY`, `UNTIL` ou `COUNT`), com `dueDate` como primeira data, `exdates` (datas tiradas) e `doneDates` (datas feitas). As datas são calculadas na hora por `shared/src/recurrence.ts`.
- Como no Google Agenda, o mês que não tem o dia (29, 30, 31) é pulado. "Último dia do mês" é `BYMONTHDAY=-1`.
- "Só este" cria um registro separado (`seriesId`) e põe a data em `exdates`. "Este e os seguintes" encerra a série na véspera e começa outra. "Todos" altera a própria série.
- Item da família compartilhado por outra pessoa: "feito" vale por data; editar e excluir valem para a série toda, sem reagendar uma data só.
- O servidor grava `lastDate` para continuar listando a série enquanto ela durar. Um app antigo não envia `repeat`, `exdates` e `doneDates`, e o servidor mantém o que tem.

## Encontrar um horário (29/12/2026)
- Três níveis: "Detalhes" (compartilhado), "Só Ocupado" (só início e fim, para quem autorizou) e "Só eu" (`visibility: 'private'`, só no celular). Para quem autorizou, o que não foi marcado como "Só eu" conta como ocupado, inclusive registros antigos.
- A autorização é o documento `families/{fid}/availability/{uid}` (`blocks`, `updatedAt`), escrito por `setFamilyAvailability`; `blocks: null` apaga. O celular reenvia quando os blocos mudam ou a cada 12 horas. Sair ou ser removido apaga.
- O cálculo é `shared/src/freeTime.ts`, com instantes em milissegundos: o celular monta as janelas e os blocos (é quem conhece os fusos). Sozinho e sem preferência, roda no celular.
- `findFamilyTime` exige, para incluir outros, papel que edita e plano Família ativo. Quem busca sempre participa. Com preferência escrita, a IA recebe só os horários livres e a frase, e devolve a ordem (1 análise); se falhar, vem em ordem de data.
- Convidados (`participants`) só existem em item compartilhado; cada um responde com `respondFamilyEvent`. Mudar data, hora ou repetição apaga as respostas.

## Visualizadores externos (29/12/2026)
- Não são membros: não ocupam vaga, podem acompanhar várias famílias e continuar na própria. Exigem plano Família ativo do responsável; se acabar, os acessos ficam pausados.
- Só responsável e administradores convidam, mudam o período e encerram. Cada membro autoriza a si mesmo (`families/{fid}/external/{uid}`); quem convida incluindo a própria agenda já autoriza a sua.
- Código de 12 caracteres, uso único, 48 h, guardado só como hash (`viewerCodes/{hash}`). Sem limite de acessos; até 50 convites por dia.
- `getViewedAgenda` confere tudo a cada visita, pelo relógio do servidor. Com período, só o que cruza a janela (blocos cortados nela) e o acesso acaba no fim; sem prazo, de ontem a 180 dias.
- "Detalhes": título, horário e local dos itens compartilhados; o resto dos blocos aparece como "Ocupado". "Só Ocupado": só horários. Nunca valores, ação, link, observações, anexos ou comentários. "Só eu" não chega ao servidor. O app do visualizador não guarda a agenda no celular.

## Papéis (aprovados pelo Robson em 28/12/2026)
| Papel | Ver | Comentar | Marcar feito e reagendar | Criar e editar | Convidar e remover |
|---|---|---|---|---|---|
| Responsável (`owner`) | Sim | Sim | Sim | Sim | Sim |
| Administrador (`admin`) | Sim | Sim | Sim | Sim | Sim, menos o responsável |
| Editor (`editor`, padrão) | Sim | Sim | Sim | Sim | Não |
| Comentador (`commenter`) | Sim | Sim | Não | Não | Não |
| Visualizador (`viewer`) | Sim | Não | Não | Não | Não |

- O servidor confere o papel em cada chamada (`CAN` em `functions/src/family.ts`). O app (`src/family/roles.ts`) só esconde os botões.
- Só o responsável nomeia administradores ou muda o papel de um. Ninguém recebe o papel de responsável.
- Convites de administrador usam o plano do responsável e deixam de valer se ele perder o papel ou for removido.
- Quem perde o direito de editar ainda pode retirar o que compartilhou.

## Funções
| Função | Quem pode | O que faz |
|---|---|---|
| `getMyFamily` | conta autenticada | família, membros ativos, convites em aberto (só para responsável e administradores, sem o código) e compromissos dos últimos 90 dias em diante |
| `createFamilyInvite` | responsável com plano Família e administradores | cria o convite para um papel; o primeiro também cria a família. O código só aparece nesta resposta |
| `setFamilyMemberRole` | responsável e administradores | troca o papel de um membro |
| `revokeFamilyInvite` | responsável e administradores | cancela um convite em aberto |
| `acceptFamilyInvite` | conta autenticada sem família | confere o hash, cria o membro ativo e consome o convite na mesma transação |
| `removeFamilyMember` | responsável e administradores | marca o membro como revogado e apaga o que ele compartilhou e comentou |
| `leaveFamily` | membro ativo | o membro sai; se for o responsável, a família é apagada para todos |
| `setFamilyAvailability` | membro | autoriza (envia os horários ocupados) ou retira (`blocks: null`) |
| `findFamilyTime` | quem está logado; com outros, editor ou acima | horários livres; preferência escrita usa 1 análise |
| `respondFamilyEvent` | convidado | responde Sim, Não ou Talvez |
| `setExternalViewConsent` | membro | autoriza ou não ser visto de fora |
| `createViewerCode`, `getViewers`, `updateViewer` | responsável ou administrador | convida, lista, muda o período ou encerra |
| `acceptViewerCode`, `getViewing`, `getViewedAgenda`, `stopViewing` | quem foi convidado | aceita, lista, lê e deixa de acompanhar |
| `saveFamilyEvent` | editor ou acima | compartilha ou atualiza um registro **próprio** |
| `updateFamilyEvent` | editor ou acima | altera qualquer compromisso compartilhado; campos não enviados ficam como estão |
| `addFamilyComment` | comentador ou acima | comenta em um compromisso |
| `deleteFamilyComment` | autor, responsável e administradores | apaga um comentário |
| `deleteFamilyEvent` | quem compartilhou, responsável e administradores | tira da família; o registro no celular de quem criou não muda |

As recusas chegam ao app em `details.reason` (ex.: `invite-expired`, `family-full`, `family-plan-required`).

## Regras
- Código com 12 caracteres aleatórios (cerca de 59 bits), uso único, 48 horas, no máximo 10 códigos errados por conta por dia.
- O tamanho da família segue o plano (`maxMembers`). Convites em aberto contam ao convidar, e o limite é conferido de novo na entrada.
- O acesso de revisor do Google Play também pode criar uma família de até 4 pessoas, porque o revisor não pode comprar o plano. A cota de IA compartilhada continua exclusiva do plano Família.
- Se o plano do responsável vencer, a família continua vendo os compromissos, mas ninguém novo entra e a IA compartilhada para.
- No celular (`src/family/`), cada sincronização compara tudo de novo: sem internet, nada se perde. Se os dois lados mudaram o mesmo compromisso, vale a versão de quem o registrou.

## Complementos (29/12/2026)
- "Informações complementares" aceita `**negrito**`, linhas que começam com `- ` (lista) e links. É texto puro no registro; a formatação é só na exibição.
- Anexos (`attachments`: id, nome, tipo, tamanho): até 10 por registro e 10 MB cada, em `files/anexos/<id>` no celular. Não vão ao servidor nem à família. O backup do Drive sobe cada um uma vez (`anexo_<id>`, base64) e a restauração os traz de volta. Arquivos sem registro são apagados na abertura do app. Abrir usa o módulo nativo `FileOpener` + FileProvider limitado a `anexos/`.
- Sala do Meet: `POST https://meet.googleapis.com/v2/spaces` direto do celular, com o escopo `meetings.space.created` pedido no primeiro uso. O endereço vai para o campo de link.
- Aviso por e-mail (`emailAlerts` no registro): o celular calcula os mesmos momentos dos lembretes e envia a `setEmailAlerts` só momento, título e a linha da notificação (até 100). O servidor guarda em `emailReminders/{uid}` até o envio; `sendEmailAlerts` roda a cada 5 minutos, manda apenas ao e-mail verificado da própria conta, até 30 por dia. A exclusão da conta apaga a lista.

## Extração: várias datas e código de barras

`ExtractionV1` ganhou dois campos opcionais, que apps antigos ignoram:

- `moreDates`: até 11 outras datas do mesmo papel (`title`, `dueDate`, `dueTime`, `amountMinor`, `category`, `uncertainty`). O app salva cada uma marcada como um registro `<id>-d<n>`.
- `barcode`: linha digitável de 47 ou 48 dígitos, só quando os dígitos verificadores conferem (`validBarcode` em `shared/`). Fica no registro do celular (e no backup do Drive); não vai para a família. A conferência não garante quem recebe o pagamento.

## Medição de uso

`reportUsage` (só com consentimento) grava `usage/{uid}` com `iid` aleatório, `firstDay`, `days` (até 60), `readDay`, `saveDay`, `inviteDay` e `inFamily`; `{ erase: true }` apaga. `dailyUsageSummary` (6h de São Paulo) apaga o que está parado há 180 dias e escreve os totais em `stats/usage`, visível no console do Firestore. O app não lê nenhum dos dois.
