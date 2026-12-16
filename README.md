# 🌿 LifeSnap

**"A IA sugere, a pessoa decide."**

🌐 **Outros idiomas:** [English](README_en.md) · [Español](README_es.md)

Aplicação de gestão doméstica que converte fotos de documentos físicos (contas, receitas médicas, recados escolares) em ações confirmadas, calendários familiares compartilhados e resumos matinais. Disponível como MVP web (HTML) e app nativo Android (React Native).

**Versão:** 0.5-scaffold (Android) · 0.5 (Web MVP)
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
- **SDK mínimo:** Android API 24 (Android 7.0) · **Target:** API 35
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
- Lógica pura e testável em `src/agenda/agendaLogic.ts`
- **Agregação completa**: documentos locais confirmados **e** eventos importados do Google Agenda aparecem juntos na grade, sem perdas entre lapsos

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
---

# 🌿 LifeSnap - English Version

**"AI suggests, humans decide."**

🌐 **Other languages:** [Português](README.md) · [Español](README_es.md)

Household management app that turns photos of physical documents (bills, medical prescriptions, school notices) into confirmed actions, shared family calendars, and morning summaries. Available as a web MVP (HTML) and a native Android app (React Native).

**Version:** 0.5-scaffold (Android) · 0.5 (Web MVP)
**Status:** Technical Validation Complete · Android app in development · Awaiting Legal Validation for Pilot
**Repository:** https://github.com/rmontteiro/Lifesnap

---

## 🎯 UX Principles

| Principle | Description |
|---|---|
| **Human Sovereignty (RF03)** | Nothing becomes a commitment without human confirmation. AI never invents data. |
| **Uncertainty Transparency (RF02)** | Fields with `high` or `missing` uncertainty are highlighted with a yellow badge. |
| **Efficiency** | From photo to confirmation in no more than 4 taps. |
| **Rigorous Accessibility** | High contrast, scalable text, targets ≥ 44pt. |
| **Welcoming Language** | No financial or technical jargon. |

---

## 📁 Repository Structure

```
lifesnap/
├── index.html                  # Web MVP (single-file, all screens)
├── apps/
│   ├── mobile/                 # Android emulator setup scripts (Ubuntu)
│   └── LifeSnapMobile/         # Native Android app (React Native 0.89 + TypeScript)
├── functions/                  # Cloud Functions (backend API + AI)
├── shared/                     # Shared domain logic (@lifesnap/shared package)
├── firebase/                   # Firebase configuration (Auth, Firestore, Storage)
└── tests/                      # Security rules & integration tests
```

---

## 🛠️ How to Run

### Option A — Web MVP in the Browser
```bash
python3 -m http.server 8080
# Open: http://localhost:8080
```

### Option B — Android Emulator (to test the Web MVP)
```bash
cd apps/mobile
chmod +x setup-android-emulator-ubuntu.sh
./setup-android-emulator-ubuntu.sh
source ~/.bashrc
python3 -m http.server 8080
emulator -avd LifeSnap_Pixel
# In the emulator: http://10.0.2.2:8080
```

### Option C — Native Android App (LifeSnapMobile)
```bash
cd apps/LifeSnapMobile
npm install
npm start              # Metro bundler
npm run android        # Build + install on emulator/device
```
- **Minimum SDK:** Android API 24 (Android 7.0) · **Target:** API 35
- Emulator: use `http://10.0.2.2:<port>` to reach local APIs on your laptop
- Tests: `npx jest`

---

## ✅ Implemented Features

### 3 Input Methods (Web + Android)
1. **📷 Photo** — Camera or gallery
2. **🎙️ Audio** — Live recording or file upload
3. **⌨️ Typing** — Complete manual form
4. **📄 Document upload** — Import existing files

### Main Screens (Android app — `apps/LifeSnapMobile`)
1. **Home / Capture** — Photo hero + methods grid
2. **Review** — "I found this. Does it look right?" with uncertainty badges
3. **Morning Summary** — "Your day in family"
4. **Agenda** — Calendar view with adjustable time lapse
5. **Family** — Members + invite via high-entropy link
6. **Backup (Google Drive)** — Connect Google account and sync

### 🗓️ Agenda with Adjustable Time Lapse (Android)
- Views: **Day · Week · Two weeks · Month**, with cursor navigation (previous/next/today)
- Pure, testable logic in `src/agenda/agendaLogic.ts`
- **Complete aggregation**: confirmed local documents **and** events imported from Google Calendar show up together in the grid, with no losses across lapses

### 🔒 Google Calendar Integration (Android)
- OAuth 2.0 with PKCE (`src/drive/googleAuth.ts`)
- Two-way sync of confirmed commitments
- Imported external events displayed in the agenda with origin marked (`source: 'gcal'`)

### ☁️ Google Drive as Document Repository (Android)
Once the Google account is connected, the app automatically creates and manages the **`Lifesnap_db`** folder at the Drive root:
```
Lifesnap_db/
└── 2026/
    ├── 01/   ← one JSON document per key-value entry
    ├── 02/
    └── ...
```
- **Key-value:** each document is stored as a file in Drive; a local **SQLite** database (`src/drive/sqliteIndex.ts`) indexes `key → fileId/path`, enabling offline index reads and full index rebuild from Drive
- Implementation in `src/drive/` (`driveStore.ts`, `pathUtils.ts`, `sqliteIndex.ts`) with tests in `__tests__/driveStore.test.ts`

---

## 🧪 Technical Validation

| Domain | Result |
|---|---|
| TypeScript build (web + mobile) | ✅ Approved |
| Unit (Shared) | ✅ 6/6 |
| Unit (Android — RN) | ✅ 11/11 (3 suites: App, reviewLogic, driveStore) |
| Rules (Security) | ✅ 5/5 |
| Integration (Functions) | ✅ 12/12 |

---

## 🚧 Pilot Blockers

- 🔴 **B3** — AI provider and data sovereignty
- 🔴 **B4** — Minors' and health data (LGPD/GDPR)

> No privacy promise will be published and no invite will be sent without formal human approval of B3 and B4.

---

## 📊 Pilot Strategy

- 50 families · 30 days · US$ 5.99/month
- Week 1 goal: 60% active · Day 30 goal: 40% active
- Infrastructure cap: US$ 50.00 in the first month

---

Copyright © 2026 LifeSnap. All rights reserved.

---
---

# 🌿 LifeSnap - Versión en español

> **"La IA sugiere, la persona decide."**

🌐 **Otros idiomas:** [Português](README.md) · [English](README_en.md)

Aplicación de gestión doméstica que convierte fotos de documentos físicos (facturas, recetas médicas, comunicados escolares) en acciones confirmadas, calendarios familiares compartidos y resúmenes matutinos. Disponible como MVP web (HTML) y aplicación nativa Android (React Native).

**Versión:** 0.5-scaffold (Android) · 0.5 (MVP Web)
**Estado:** Validación Técnica Concluida · App Android en desarrollo · Esperando Validación Jurídica para Piloto
**Repositorio:** https://github.com/rmontteiro/Lifesnap

---

## 🎯 Principios de UX

| Principio | Descripción |
|---|---|
| **Soberanía Humana (RF03)** | Nada se convierte en compromiso sin confirmación humana. La IA nunca inventa datos. |
| **Transparencia de Incertidumbre (RF02)** | Campos con incertidumbre `high` o `missing` se destacan con una etiqueta amarilla. |
| **Eficiencia** | De la foto a la confirmación en no más de 4 toques. |
| **Accesibilidad Rigurosa** | Alto contraste, texto escalable, objetivos ≥ 44pt. |
| **Lenguaje Acogedor** | Sin jerga financiera ni técnica. |

---

## 📁 Estructura del Repositorio

```
lifesnap/
├── index.html                  # MVP Web (archivo único, todas las pantallas)
├── apps/
│   ├── mobile/                 # Scripts de configuración del emulador Android (Ubuntu)
│   └── LifeSnapMobile/         # App nativa Android (React Native 0.89 + TypeScript)
├── functions/                  # Cloud Functions (API backend + IA)
├── shared/                     # Lógica de dominio compartida (paquete @lifesnap/shared)
├── firebase/                   # Configuración de Firebase (Auth, Firestore, Storage)
└── tests/                      # Pruebas de reglas de seguridad e integración
```

---

## 🛠️ Cómo Ejecutar

### Opción A — MVP Web en el Navegador
```bash
python3 -m http.server 8080
# Accedé: http://localhost:8080
```

### Opción B — Emulador Android (para probar el MVP Web)
```bash
cd apps/mobile
chmod +x setup-android-emulator-ubuntu.sh
./setup-android-emulator-ubuntu.sh
source ~/.bashrc
python3 -m http.server 8080
emulator -avd LifeSnap_Pixel
# En el emulador: http://10.0.2.2:8080
```

### Opción C — App Nativa Android (LifeSnapMobile)
```bash
cd apps/LifeSnapMobile
npm install
npm start              # Metro bundler
npm run android        # Build + instalación en emulador/dispositivo
```
- **SDK mínimo:** Android API 24 (Android 7.0) · **Target:** API 35
- Emulador: usá `http://10.0.2.2:<puerto>` para acceder a APIs locales de tu laptop
- Pruebas: `npx jest`

---

## ✅ Funcionalidades Implementadas

### 3 Métodos de Entrada (Web + Android)
1. **📷 Fotografía** — Cámara o galería
2. **🎙️ Audio** — Grabación en vivo o subida de archivo
3. **⌨️ Tipeo** — Formulario manual completo
4. **📄 Subida de documento** — Importación de archivos existentes

### Pantallas Principales (App Android — `apps/LifeSnapMobile`)
1. **Inicio / Captura** — Hero de foto + grilla de métodos
2. **Revisión** — "Encontré esto. ¿Confiás?" con etiquetas de incertidumbre
3. **Resumen Matutino** — "Tu día en familia"
4. **Agenda** — Vista tipo calendario con lapso temporal ajustable
5. **Familia** — Miembros + invitación vía link de alta entropía
6. **Backup (Google Drive)** — Conexión de cuenta Google y sincronización

### 🗓️ Agenda con Lapso Temporal Ajustable (Android)
- Vistas: **Día · Semana · 15 días · Mes**, con navegación por cursor (anterior/siguiente/hoy)
- Lógica pura y testeable en `src/agenda/agendaLogic.ts`
- **Agregación completa**: los documentos locales confirmados **y** los eventos importados de Google Calendar aparecen juntos en la grilla, sin pérdidas entre lapsos

### 🔒 Integración con Google Calendar (Android)
- OAuth 2.0 con PKCE (`src/drive/googleAuth.ts`)
- Sincronización bidireccional de compromisos confirmados
- Eventos externos importados mostrados en la agenda con origen marcado (`source: 'gcal'`)

### ☁️ Google Drive como Repositorio de Documentos (Android)
Al conectar la cuenta Google, la app crea y gestiona automáticamente la carpeta **`Lifesnap_db`** en la raíz de Drive:
```
Lifesnap_db/
└── 2026/
    ├── 01/   ← un documento JSON por entrada clave-valor
    ├── 02/
    └── ...
```
- **Clave-valor:** cada documento se guarda como archivo en Drive; una base **SQLite local** (`src/drive/sqliteIndex.ts`) indexa `clave → fileId/ruta`, permitiendo leer el índice sin conexión y reconstruirlo desde Drive
- Implementación en `src/drive/` (`driveStore.ts`, `pathUtils.ts`, `sqliteIndex.ts`) con pruebas en `__tests__/driveStore.test.ts`

---

## 🧪 Validación Técnica

| Dominio | Resultado |
|---|---|
| Build TypeScript (web + mobile) | ✅ Aprobado |
| Unitario (Shared) | ✅ 6/6 |
| Unitario (Android — RN) | ✅ 11/11 (3 suites: App, reviewLogic, driveStore) |
| Reglas (Security) | ✅ 5/5 |
| Integración (Functions) | ✅ 12/12 |

---

## 🚧 Bloqueadores para Piloto

- 🔴 **B3** — Proveedor de IA y soberanía de datos
- 🔴 **B4** — Datos de menores y salud (LGPD/GDPR)

> Ninguna promesa de privacidad será publicada y ninguna invitación será enviada sin aprobación humana formal de B3 y B4.

---

## 📊 Estrategia de Piloto

- 50 familias · 30 días · US$ 5,99/mes
- Meta semana 1: 60% activas · Meta día 30: 40% activas
- Techo de infraestructura: US$ 50,00 en el primer mes

---

Copyright © 2026 LifeSnap. Todos los derechos reservados.
