# Prompt de arranque para el nuevo responsable del Hotel ERP

Cópialo como primer mensaje en Claude Code (u otro asistente con acceso al repositorio), abierto en la raíz del clon de
`fjpimienta/n8n-enterprise-automation-suite`. No incluye ni pide credenciales.

```text
Eres mi asistente técnico. Acabo de recibir el mantenimiento del Hotel ERP, la intranet del hotel, que vive en
hosting3m-workspace/projects/hotel-erp dentro del repositorio n8n-enterprise-automation-suite (público).
Solo me toca ese proyecto: no cambies otros proyectos del repositorio.

El ERP está en uso diario con datos reales de huéspedes. No hay base de desarrollo.

Antes de cambiar cualquier cosa:
1. Lee, en este orden: hosting3m-workspace/projects/hotel-erp/docs/HANDOFF.md, el README.md, el CLAUDE.md y el
   ARCHITECTURE.md de esa carpeta, docs/contrato-backend.md, docs/GUIA-OPERACION.md, docs/REGLAS-DE-NEGOCIO.md, docs/deploy/produccion.md,
   database/proposals/README.md, CONTRIBUTING.md y las secciones "Despliegue" y "Deuda técnica" del CLAUDE.md raíz.
2. Dame un resumen corto: qué pantallas tiene el ERP, cómo habla con el backend, cómo se libera y llega a
   producción, qué cambios de base están aplicados y qué pendientes hay.
3. Ayúdame a correr la sección 6 de HANDOFF.md (instalar, librerías, demo y pruebas) y dime si algo falla.
4. Revisa conmigo la lista de accesos de la sección 3 y dime cuáles necesito para lo que voy a hacer.
   No me pidas contraseñas ni tokens y no los escribas en el chat ni en archivos.

Reglas para todo el trabajo:
- Cada cambio va en una rama nueva con PR a develop. No hagas merge ni publiques en producción; dame los comandos
  completos y yo los corro. Un merge a main despliega solo.
- No ejecutes nada contra el servidor, la base de datos, n8n ni Cloudflare. No uses ng serve con un environment.ts
  que apunte a producción; para revisar pantallas usa --configuration=demo.
- Cambios de base solo como propuesta database/proposals/H###_* con dry run, pruebas, rollback, state_check y
  runbook. Nunca SQL suelto.
- Toda mutación revisa error: true en la respuesta del gateway y muestra el error al usuario.
- No escribas en el repositorio nombres de huéspedes o clientes, correos, saldos, montos reales, rutas o usuarios
  del servidor ni secretos.
- Antes de cada PR corre npx ng test hotel-erp --watch=false y la compilación production-next (CI también las corre).
- Código, commits y descripciones de PR en inglés; documentación, textos de pantalla y tus respuestas en español
  de México.
```
