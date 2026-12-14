# 📋 READMEs Prontos para Copiar e Colar

Vou te dar os 3 arquivos em blocos separados. Você cria cada um pela interface web do GitHub (mais fácil que terminal).

---

## 🌐 Como criar os arquivos pela web do GitHub

1. Abra https://github.com/rmontteiro/Lifesnap
2. Clique em **"Add file"** → **"Create new file"**
3. No campo do nome do arquivo, digite o nome (ex: `README_en.md`)
4. Cole o conteúdo correspondente no editor grande
5. Role até o final e clique em **"Commit changes"** (botão verde)
6. Repita para cada arquivo

---

## 📄 ARQUIVO 1: `README.md` (Português Brasileiro)

**Nome do arquivo:** `README.md`

```markdown
# 🌿 LifeSnap

> **"A IA sugere, a pessoa decide."**

🌐 **Outros idiomas:** [English](README_en.md) · [Español](README_es.md)

Aplicação mobile de gestão doméstica que converte fotos de documentos físicos (contas, receitas médicas, recados escolares) em ações confirmadas, calendários familiares compartilhados e resumos matinais.

**Versão:** 0.5  
**Status:** Validação Técnica Concluída · Aguardando Validação Jurídica para Piloto  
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

## 🛠️ Como executar o MVP

### Opção A — Navegador Desktop
```bash
python3 -m http.server 8080
# Acesse: http://localhost:8080
```

### Opção B — Emulador Android no Ubuntu
```bash
cd apps/mobile
chmod +x setup-android-emulator-ubuntu.sh
./setup-android-emulator-ubuntu.sh
source ~/.bashrc
python3 -m http.server 8080
emulator -avd LifeSnap_Pixel
# No emulador: http://10.0.2.2:8080
```

---

## ✅ Funcionalidades Implementadas

### 3 Métodos de Entrada
1. **📷 Fotografia** — Câmera ou galeria
2. **🎙️ Áudio** — Gravação ao vivo ou upload de arquivo
3. **⌨️ Digitação** — Formulário manual completo

### 5 Telas Principais
1. **Captura** — Hero de foto + grid de métodos
2. **Revisão** — "Encontrei isto. Confere?" com selos de incerteza
3. **Resumo Matinal** — "Seu dia em família"
4. **Agenda** — Google Calendar style com 8 views (Horária → Anual)
5. **Família** — Membros + convite via link de alta entropia
6. **Privacidade** — Controle total + integração Google Agenda

---

## 🧪 Validação Técnica (v0.5)

| Domínio | Resultado |
|---|---|
| Build | ✅ Aprovado |
| Unidade (Shared) | ✅ 6/6 |
| Regras (Security) | ✅ 5/5 |
| Integração (Functions) | ✅ 12/12 |
| **Total** | **✅ 23/23** |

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
```

---

## 📄 ARQUIVO 2: `README_en.md` (Inglês Americano)

**Nome do arquivo:** `README_en.md`

```markdown
# 🌿 LifeSnap

> **"AI suggests, humans decide."**

🌐 **Other languages:** [Português](README.md) · [Español](README_es.md)

Mobile app for household management that turns photos of physical documents (bills, medical prescriptions, school notices) into confirmed actions, shared family calendars, and morning summaries.

**Version:** 0.5  
**Status:** Technical Validation Complete · Awaiting Legal Validation for Pilot  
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

## 🛠️ How to Run the MVP

### Option A — Desktop Browser
```bash
python3 -m http.server 8080
# Open: http://localhost:8080
```

### Option B — Android Emulator on Ubuntu
```bash
cd apps/mobile
chmod +x setup-android-emulator-ubuntu.sh
./setup-android-emulator-ubuntu.sh
source ~/.bashrc
python3 -m http.server 8080
emulator -avd LifeSnap_Pixel
# In emulator: http://10.0.2.2:8080
```

---

## ✅ Implemented Features

### 3 Input Methods
1. **📷 Photo** — Camera or gallery
2. **🎙️ Audio** — Live recording or file upload
3. **⌨️ Typing** — Complete manual form

### 5 Main Screens
1. **Capture** — Photo hero + methods grid
2. **Review** — "I found this. Does it look right?" with uncertainty badges
3. **Morning Summary** — "Your day in family"
4. **Agenda** — Google Calendar style with 8 views (Hourly → Yearly)
5. **Family** — Members + invite via high-entropy link
6. **Privacy** — Full control + Google Calendar integration

---

## 🧪 Technical Validation (v0.5)

| Domain | Result |
|---|---|
| Build | ✅ Approved |
| Unit (Shared) | ✅ 6/6 |
| Rules (Security) | ✅ 5/5 |
| Integration (Functions) | ✅ 12/12 |
| **Total** | **✅ 23/23** |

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
```

---

## 📄 ARQUIVO 3: `README_es.md` (Espanhol Argentino)

**Nome do arquivo:** `README_es.md`

```markdown
# 🌿 LifeSnap

> **"La IA sugiere, la persona decide."**

🌐 **Otros idiomas:** [Português](README.md) · [English](README_en.md)

Aplicación mobile de gestión doméstica que convierte fotos de documentos físicos (facturas, recetas médicas, comunicados escolares) en acciones confirmadas, calendarios familiares compartidos y resúmenes matutinos.

**Versión:** 0.5  
**Estado:** Validación Técnica Concluida · Esperando Validación Jurídica para Piloto  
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

## 🛠️ Cómo ejecutar el MVP

### Opción A — Navegador de escritorio
```bash
python3 -m http.server 8080
# Accedé: http://localhost:8080
```

### Opción B — Emulador Android en Ubuntu
```bash
cd apps/mobile
chmod +x setup-android-emulator-ubuntu.sh
./setup-android-emulator-ubuntu.sh
source ~/.bashrc
python3 -m http.server 8080
emulator -avd LifeSnap_Pixel
# En el emulador: http://10.0.2.2:8080
```

---

## ✅ Funcionalidades Implementadas

### 3 Métodos de Entrada
1. **📷 Fotografía** — Cámara o galería
2. **🎙️ Audio** — Grabación en vivo o subida de archivo
3. **⌨️ Tipeo** — Formulario manual completo

### 5 Pantallas Principales
1. **Captura** — Hero de foto + grilla de métodos
2. **Revisión** — "Encontré esto. ¿Confiás?" con etiquetas de incertidumbre
3. **Resumen Matutino** — "Tu día en familia"
4. **Agenda** — Estilo Google Calendar con 8 vistas (Horaria → Anual)
5. **Familia** — Miembros + invitación vía link de alta entropía
6. **Privacidad** — Control total + integración Google Agenda

---

## 🧪 Validación Técnica (v0.5)

| Dominio | Resultado |
|---|---|
| Build | ✅ Aprobado |
| Unitario (Shared) | ✅ 6/6 |
| Reglas (Security) | ✅ 5/5 |
| Integración (Functions) | ✅ 12/12 |
| **Total** | **✅ 23/23** |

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
```

---

## ✅ Checklist Final

Depois de criar os 3 arquivos pela web, seu repositório vai ter:

```
📄 README.md          ← Português (principal, aparece na home)
📄 README_en.md       ← Inglês americano
📄 README_es.md       ← Espanhol argentino
📄 index.html         ← O app LifeSnap
📄 .gitignore
```

Na página principal do GitHub, o README.md vai aparecer automaticamente com os links para as outras versões no topo:

> 🌐 **Outros idiomas:** [English](README_en.md) · [Español](README_es.md)

---

**Me avisa quando terminar os 3 uploads!** 🚀
