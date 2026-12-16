# 🌿 LifeSnap - Versión en español

> **"La IA sugiere, la persona decide."**

🌐 **Otros idiomas:** [Português](README.md) · [English](README_en.md)

Aplicación de gestión doméstica que convierte fotos de documentos físicos (facturas, recetas médicas, comunicados escolares) en acciones confirmadas, calendarios familiares compartidos y resúmenes matutinos. Disponible como MVP web (HTML) y aplicación nativa Android (React Native).

**Versión:** 0.6 (Android) · 0.5 (MVP Web)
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
- **SDK mínimo:** Android API 24 (Android 7.0) · **Compile/Target:** API 37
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
- Lógica pura y testeable en `src/agenda/agendaLogic.ts` (cubierta por pruebas unitarias)
- **Agregación completa**: los documentos locales confirmados **y** los eventos importados de Google Calendar aparecen juntos en la grilla, sin pérdidas entre lapsos
- ⚠️ *Roadmap:* la pantalla visual `AgendaScreen` aún no está registrada en el navegador de la app; la lógica de agregación ya está integrada a la API y a las pruebas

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
