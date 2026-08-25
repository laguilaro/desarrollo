# soypaciente.ar / HCT Manager — Guía para Claude Code

> Este archivo lo lee Claude Code al inicio de cada sesión. Es el "onboarding" del proyecto.

## Qué es el proyecto
Aplicación web de **Historia Clínica Transversal (HCT)** para la plataforma **soypaciente.ar** (de la consultora **LTN Sistemas**). Hoy es el MVP1: una app de HTML + CSS + JavaScript vanilla, **sin build step**, dividida en `index.html` + `css/styles.css` + `js/app.js`, con Firebase.

- **Stack:** Firebase Auth (Google Identity Services) + Cloud Firestore + Firebase App Check (reCAPTCHA v3). Bootstrap 5 y librería `docx` (cliente) por CDN.
- **Hosting:** Firebase Hosting. Proyecto Firebase: `hcpl-manager-ddd87`. Dominio: `soypaciente.ar`.
- **Repo/deploy:** este directorio (`D:\Git\desarrollo`), remoto `github.com/laguilaro/desarrollo`, rama `main`.

## Estructura
- `index.html` — el marcado de la app (todas las pantallas se muestran/ocultan con clases/estilos); referencia a `css/styles.css` y `js/app.js`. Los `<script src="...">` de CDN (Bootstrap, Google Identity Services, Firebase, docx) van directamente en `index.html`, en el mismo orden en que se cargan.
- `css/styles.css` — todo el CSS propio de la app (fuera de las hojas de estilo por CDN de Bootstrap/Bootstrap Icons/Google Fonts, que se linkean en `index.html`).
- `js/app.js` — todo el JavaScript propio de la app (Firebase, Store, navegación, formularios, generación de .docx, Drive, etc.).
- `firestore.rules` — reglas de seguridad de la base.
- `firebase.json` — hosting (`"public":"."`) + headers de seguridad.
- `.firebaserc` — proyecto por defecto (hcpl-manager-ddd87).
- `.github/workflows/` — deploy automático a Firebase Hosting.

## Cómo desplegar
Desde este repo, en Git Bash:
```
firebase deploy --only hosting
```
(El auto-deploy por `git push` requiere que estén commiteados `.github/`, `firebase.json`, `.firebaserc` y que exista el secret `FIREBASE_SERVICE_ACCOUNT_HCPL_MANAGER_DDD87` en GitHub.)

Checklist de deploy: probar en el navegador → `git diff` → commit → `firebase deploy --only hosting` (o `git push`) → verificar en `https://soypaciente.ar` con Ctrl+Shift+R.

## Convenciones de código (importantes)
- **Sin espejo:** ya no se mantiene una copia duplicada del HTML. Un solo `index.html`, con su CSS en `css/styles.css` y su JS en `js/app.js`.
- **Anti-XSS (OWASP A03):** todo dato de usuario que se inyecte en `innerHTML` debe pasar por el helper `esc()` (ya existe en el código). Nunca interpolar datos crudos en HTML.
- **Config de Firebase es pública, NO es secreto:** el objeto `firebaseConfig` (con `apiKey`) está pensado para viajar en el cliente; está bien que esté en `index.html`. Lo que NUNCA va al cliente ni al repo son **secretos reales**: la **clave secreta de reCAPTCHA** (va en la consola de Firebase → App Check) y cualquier **service account** (va en GitHub Secrets). La clave de sitio de reCAPTCHA (`APPCHECK_SITE_KEY`) sí es pública y va en el código.
- **Firestore async:** usar `async/await`; loguear errores a consola, no exponer detalles de Firebase en la UI.
- **`const` por defecto**, `let` solo si se reasigna.

## Modelo de datos (hoy) y hacia dónde va
- **Hoy (MVP1, profesional-céntrico):** cada profesional guarda sus datos en `hcpl_users/{uid}` (con los pacientes anidados por DNI). Regla: cada usuario solo lee/escribe su propio documento (`request.auth.uid == uid`). Por diseño, un profesional NO ve las historias de otro.
- **Hacia dónde va (MVP2, paciente-céntrico):** la HCT pasa a ser del paciente (colección central `pacientes/{dni}` + subcolecciones), compartida entre médicos según **vínculos y consentimiento**. Ver `Documentacion Funcional/` (backlog, HU y modelo de datos MEJORAS).

## Seguridad
- **App Check** activo con reCAPTCHA v3, en **modo monitor (Supervisión)**. NO activar Enforce hasta que las métricas muestren ~100% verificado en escritorio y celular.
- **Cifrado de HCT:** decisión tomada = opción B (claves gestionadas) en 2 etapas. Etapa 1 (ahora): cifrado at-rest de Firestore (por defecto) + reglas fuertes + auditoría. Etapa 2 (a futuro): cifrado por campo con Google Cloud KMS (requiere un backend / Cloud Functions).
- Cumplir Ley 25.326 (Habeas Data) y OWASP Top 10.

## Al pedir cambios a Claude Code
- Pedile que **sanitice** cualquier dato de usuario que muestre en pantalla.
- Antes de tocar reglas de Firestore, revisar que no rompan el aislamiento por usuario (o, en MVP2, el acceso por vínculo).
- No proponer un build tool salvo que se decida explícitamente: por ahora se mantiene vanilla, sin build.
