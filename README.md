# HCPL Manager

Sistema de gestión de **Historias Clínicas Personales Longitudinales (HCPL)** para profesionales de la salud que atienden pacientes de forma particular o en consultorios pequeños, sin un sistema de historia clínica electrónica institucional.

Proyecto final del curso **Inteligencia Artificial Aplicada a Organizaciones** — UTN-FRBA.

## Qué hace

- Login restringido por cuenta de Google (allowlist de emails autorizados).
- Alta de pacientes con un wizard paso a paso (identificación, antecedentes familiares y personales, medicación, consultas, estudios, seguimiento).
- Generación automática de la Historia Clínica completa en formato Word (.docx), con el formato estándar HCPL.
- Respaldo automático del .docx en la carpeta de Google Drive del usuario.
- Base de datos real en la nube (Google Cloud Firestore), con reglas de seguridad que aíslan los datos de cada usuario.
- Sincronización automática entre dispositivos: los datos viven en Firestore, no solo en el navegador.

## App en producción

👉 **https://hcpl-manager-ddd87.web.app**

> La app está en modo "Prueba" en Google Cloud (no verificada por Google). Para poder loguearse y probarla, escribir a **laguilaro@gmail.com** pidiendo que se agregue tu cuenta de Google a la lista de usuarios autorizados.

## Stack tecnológico

| Componente | Tecnología |
|---|---|
| Frontend | HTML5 + CSS3 + JavaScript vanilla + Bootstrap 5.3.2 |
| Autenticación | Google Identity Services (OAuth 2.0) + Firebase Authentication |
| Base de datos | Google Cloud Firestore |
| Almacenamiento de archivos | Google Drive API |
| Generación de documentos | Librería `docx` (JavaScript, en el navegador) |
| Hosting | Firebase Hosting, con auto-deploy desde GitHub Actions |

Más detalle de por qué se eligió cada tecnología, arquitectura, evidencia de funcionamiento, evaluación UX/UI, ciberseguridad y reflexión sobre el uso de IA en el desarrollo: ver `Informe_Final_HCPL_Manager.pdf` en este repositorio.

## Desarrollo

Este proyecto se construyó en co-work con **Claude (Anthropic)** como asistente de desarrollo: diseño y escritura del código, debugging iterativo de errores reales (integración con Google Drive, generación de Word, migración a Firebase, despliegue), y documentación. El detalle del proceso está en el informe final y en la guía paso a paso (`Guia_Firebase_HCPL.docx`) incluidos en este repositorio.

## Archivos principales

- `index.html` — aplicación completa (frontend + lógica), un solo archivo.
- `firestore.rules` — reglas de seguridad de la base de datos.
- `firebase.json`, `.firebaserc` — configuración de Firebase Hosting.
- `.github/workflows/` — workflows de despliegue automático.

## Seguridad

Login obligatorio con Google + allowlist de usuarios autorizados. Los datos de cada usuario están aislados en Firestore por reglas de seguridad (`request.auth.uid == uid`). Ver la Sección 6 del informe final para el detalle completo de riesgos evaluados y medidas tomadas.

## Autora

Laura Aguilar — laguilaro@gmail.com
