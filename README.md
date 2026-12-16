# 🌿 LifeSnap

**"A IA sugere, a pessoa decide."**

🌐 **Outros idiomas:** [English](README_en.md) · [Español](README_es.md)

Aplicação de gestão doméstica que converte fotos de documentos físicos (contas, receitas médicas, recados escolares) em ações confirmadas, calendários familiares compartilhados e resumos matinais. Disponível como MVP web (HTML) e app nativo Android (React Native).

**Versão:** 0.6 (Android) · 0.5 (Web MVP)
**Status:** Validação Técnica Concluída · App Android em desenvolvimento · Aguardando Validação Jurídica para Piloto
**Repositório:** https://github.com/rmontteiro/Lifesnap

---

## 🎯 Princípios de UX

| Princípio | Descrição |
|---|---|
| **Soberania Humana (RF03)** | Nada vira compromisso sem confirmação humana. A IA nunca inventa dados. |
| **Transparência de Incerteza (RF02)** | Campos com incerteza `high` ou `missing` são destacados com selo amarelo. |
| **Eficiência** | Da foto à confirmação em no máximo 4 toques. |
| **Acessibilidade Rigorosa** | Contraste alto, texto escalável, alvos ≥ 44pt. |
| **Linguagem Acolhedora** | Sem jargão financeiro ou técnico. |

---

## 📁 Estrutura do Repositório

```
lifesnap/
├── index.html                  # MVP Web (single-file, todas as telas)
├── apps/
│   ├── mobile/                 # Scripts de setup do emulador Android (Ubuntu)
│   └── LifeSnapMobile/         # App nativo Android (React Native 0.89 + TypeScript)
├── functions/                  # Cloud Functions (Backend API + IA)
├── shared/                     # Lógica de domínio compartilhada (pacote @lifesnap/shared)
├── firebase/                   # Configuração Firebase (Auth, Firestore, Storage)
└── tests/                      # Testes de regras de segurança e integração
```

---

## 🛠️ Como Executar

### Opção A — MVP Web no Navegador
```bash
python3 -m http.server 8080
# Acesse: http://localhost:8080
```

### Opção B — Emulador Android (para testar o MVP Web)
```bash
cd apps/mobile
chmod +x setup-android-emulator-ubuntu.sh
./setup-android-emulator-ubuntu.sh
source ~/.bashrc
python3 -m http.server 8080
emulator -avd LifeSnap_Pixel
# No emulador: http://10.0.2.2:8080
```

### Opção C — App Nativo Android (LifeSnapMobile)
```bash
cd apps/LifeSnapMobile
npm install
npm start              # Metro bundler
npm run android        # Build + instalação no emulador/dispositivo
```
- **SDK mínimo:** Android API 24 (Android 7.0) · **Compile/Target:** API 37
- Emulador: use `http://10.0.2.2:<porta>` para acessar APIs locais do laptop
- Testes: `npx jest`

---

## ✅ Funcionalidades Implementadas

### 3 Métodos de Entrada (Web + Android)
1. **📷 Fotografia** — Câmera ou galeria
2. **🎙️ Áudio** — Gravação ao vivo ou upload de arquivo
3. **⌨️ Digitação** — Formulário manual completo
4. **📄 Upload de documento** — Importação de arquivos existentes

### Telas Principais (App Android — `apps/LifeSnapMobile`)
1. **Home / Captura** — Hero de foto + grid de métodos
2. **Revisão** — "Encontrei isto. Confere?" com selos de incerteza
3. **Resumo Matinal** — "Seu dia em família"
4. **Agenda** — Formato agenda com lapso temporal ajustável
5. **Família** — Membros + convite via link de alta entropia
6. **Backup (Google Drive)** — Conexão da conta Google e sincronização

### 🗓️ Agenda com Lapso Temporal Ajustável (Android)
- Views: **Dia · Semana · 15 dias · Mês**, com navegação por cursor (anterior/próximo/hoje)
- Lógica pura e testável em `src/agenda/agendaLogic.ts` (coberta por testes unitários)
- **Agregação completa**: documentos locais confirmados **e** eventos importados do Google Agenda aparecem juntos na grade, sem perdas entre lapsos
- ⚠️ *Roadmap:* a tela visual `AgendaScreen` ainda será registrada no navegador do app; a lógica de agregação já está integrada à API e aos testes

### 🔒 Integração Google Agenda (Android)
- OAuth 2.0 com PKCE (`src/drive/googleAuth.ts`)
- Sincronização bidirecional de compromissos confirmados
- Importação de eventos externos exibida na agenda com origem marcada (`source: 'gcal'`)

### ☁️ Google Drive como Repositório de Documentos (Android)
Ao conectar a conta Google, o app cria e gerencia automaticamente a pasta **`Lifesnap_db`** na raiz do Drive:
```
Lifesnap_db/
└── 2026/
    ├── 01/   ← um documento JSON por chave-valor
    ├── 02/
    └── ...
```
- **Chave-valor:** cada documento é gravado como arquivo no Drive; um banco **SQLite local** (`src/drive/sqliteIndex.ts`) indexa `chave → fileId/caminho`, permitindo leitura offline do índice e reconstrução do índice a partir do Drive
- Implementação em `src/drive/` (`driveStore.ts`, `pathUtils.ts`, `sqliteIndex.ts`) com testes em `__tests__/driveStore.test.ts`

---

## 🧪 Validação Técnica

| Domínio | Resultado |
|---|---|
| Build TypeScript (web + mobile) | ✅ Aprovado |
| Unidade (Shared) | ✅ 6/6 |
| Unidade (Android — RN) | ✅ 11/11 (3 suítes: App, reviewLogic, driveStore) |
| Regras (Security) | ✅ 5/5 |
| Integração (Functions) | ✅ 12/12 |

---

## 🚧 Bloqueadores para Piloto

- 🔴 **B3** — Provedor de IA e soberania de dados
- 🔴 **B4** — Dados de menores e saúde (LGPD/GDPR)

> Nenhuma promessa de privacidade será publicada e nenhum convite será enviado sem aprovação humana formal de B3 e B4.

---

## 📊 Estratégia de Piloto

- 50 famílias · 30 dias · US$ 5,99/mês
- Meta semana 1: 60% ativas · Meta dia 30: 40% ativas
- Teto de infraestrutura: US$ 50,00 no primeiro mês

---

Copyright © 2026 LifeSnap. Todos os direitos reservados.

---
