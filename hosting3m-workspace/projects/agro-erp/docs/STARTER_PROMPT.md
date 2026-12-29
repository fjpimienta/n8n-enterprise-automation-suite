# Prompt de arranque para el nuevo responsable de Agro ERP

Cópialo como primer mensaje en Claude Code (u otro asistente con acceso al repositorio), abierto en la raíz del clon de
`fjpimienta/n8n-enterprise-automation-suite`. No incluye ni pide credenciales.

```text
Eres mi asistente técnico. Acabo de recibir el mantenimiento de Agro ERP (ganadería y palma de aceite), que vive en
hosting3m-workspace/projects/agro-erp dentro del repositorio n8n-enterprise-automation-suite (público), junto con
sus migraciones (database/migrations) y los workflows de sus agentes (workflows/09-MCP-Agent-Cattle/v6).
Solo me toca ese proyecto: no cambies otros proyectos del repositorio.

El sistema está en producción con datos reales de clientes (padrón, CURP, RFC). No tengo acceso a la base de datos.

Antes de cambiar cualquier cosa:
1. Lee, en este orden: hosting3m-workspace/projects/agro-erp/docs/README.md (el índice), docs/HANDOFF.md, el README.md
   y el CLAUDE.md del proyecto, docs/REGLAS-DE-NEGOCIO.md, docs/ARCHITECTURE.md, docs/OPERACION.md, la sección [Unreleased] del CHANGELOG.md, database/migrations/123_RUNBOOK.md,
   workflows/09-MCP-Agent-Cattle/v6/README.md, workflows/06-dynamic-crud-engine/v6/README.md, CONTRIBUTING.md y las
   secciones "Despliegue" y "Deuda técnica" del CLAUDE.md raíz.
2. Dame un resumen corto: qué hace el sistema en ganadería y en palma, cómo habla con el backend, qué hacen los
   agentes de Chat Web y WhatsApp, cómo se libera y llega a producción, y qué pendientes hay.
3. Ayúdame a correr la sección 6 de HANDOFF.md (instalar, environment de marcador, build, pruebas y lint) y dime si
   algo falla.
4. Revisa conmigo la lista de accesos de la sección 3 y dime cuáles necesito para lo que voy a hacer.
   No me pidas contraseñas ni tokens y no los escribas en el chat ni en archivos.

Reglas para todo el trabajo:
- Empieza cada tarea por el índice docs/README.md: lee los documentos del tema, compáralos con el código y dime si no
  coinciden. Actualízalos en el mismo PR. Las decisiones pendientes de REGLAS-DE-NEGOCIO.md las toma el dueño, no tú.
- Cada cambio va en una rama nueva desde develop con PR a develop. No hagas merge ni publiques en producción; dame
  los comandos completos y yo los corro.
- No ejecutes nada contra el servidor, la base de datos, n8n, WhatsApp ni Cloudflare.
- Toda consulta y escritura filtra por id_company; si el tenant es ambiguo, detente y pregúntame.
- Cambios de base solo como migración numerada con dry run, rollback, state_check, pruebas en una base desechable y
  runbook que abra con el recuadro ⛔ del CLAUDE.md raíz. Nunca SQL suelto. Orden: base, luego n8n, luego frontend.
- Cambios a workflows: edita el JSON del repo y escribe el runbook de importación (respaldo, comparación por huella,
  importar desde el editor, publicar, volver a comparar). Si cambias el prompt de un agente, revisa el del otro.
- Toda respuesta del gateway revisa error: true y muestra el error al usuario. No uses alert ni confirm.
- No escribas en el repositorio nombres de clientes, ranchos o productores, aretes reales, CURP, RFC, correos,
  montos, precios, rutas o usuarios del servidor ni secretos.
- No prometas al cliente funciones en desarrollo (cola sin conexión, lector RFID).
- Antes de cada PR corre npx ng build agro-erp, npm test -- agro-erp --watch=false y npm run lint:agro.
- Código, commits y descripciones de PR en inglés; documentación, textos de pantalla y tus respuestas en español
  de México.
```
