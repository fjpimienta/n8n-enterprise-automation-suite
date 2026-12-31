# Documentación de la suite

Mapa de los documentos del repositorio. Cada aplicación guarda los suyos en su carpeta; aquí solo se enlazan. Revisado el 2026-12-29.

## Empieza aquí

| Documento | Para qué |
|---|---|
| [README de la suite](../README.md) | Qué módulos hay, cómo se conectan y en qué estado están |
| [CLAUDE.md](../CLAUDE.md) | Reglas que aplican a todo el repositorio, despliegue y deuda técnica |
| [CONTRIBUTING.md](../CONTRIBUTING.md) | Ramas, commits, PR, CI y manejo de secretos |
| [CHANGELOG.md](../CHANGELOG.md) | Cambios de la suite por fecha |
| [SECURITY.md](../SECURITY.md) | Cómo reportar una vulnerabilidad en privado |

## Aplicaciones y librerías

| Proyecto | Documentos |
|---|---|
| Hotel ERP | [README](../hosting3m-workspace/projects/hotel-erp/README.md) · [índice](../hosting3m-workspace/projects/hotel-erp/docs/README.md) · [guía de operación](../hosting3m-workspace/projects/hotel-erp/docs/GUIA-OPERACION.md) · [reglas de negocio](../hosting3m-workspace/projects/hotel-erp/docs/REGLAS-DE-NEGOCIO.md) |
| Sitio del hotel | [README](../hosting3m-workspace/projects/hotel-website/README.md) · [índice](../hosting3m-workspace/projects/hotel-website/docs/README.md) · [reglas de negocio](../hosting3m-workspace/projects/hotel-website/docs/REGLAS-DE-NEGOCIO.md) · [operación](../hosting3m-workspace/projects/hotel-website/docs/OPERACION.md) |
| Agro ERP | [Índice](../hosting3m-workspace/projects/agro-erp/docs/README.md) · [README](../hosting3m-workspace/projects/agro-erp/README.md) · [reglas de negocio](../hosting3m-workspace/projects/agro-erp/docs/REGLAS-DE-NEGOCIO.md) · [operación](../hosting3m-workspace/projects/agro-erp/docs/OPERACION.md) · manuales de usuario: [ganadería](../hosting3m-workspace/projects/agro-erp/docs/MANUAL_USUARIO.md) y [palma](../hosting3m-workspace/projects/agro-erp/docs/MANUAL_USUARIO_PALMA.md) |
| Sitio Hosting3M | [README](../hosting3m-workspace/projects/hosting3m-site/README.md) · [índice](../hosting3m-workspace/projects/hosting3m-site/docs/README.md) · [datos y decisiones](../hosting3m-workspace/projects/hosting3m-site/docs/BUSINESS-FACTS.md) · [operación](../hosting3m-workspace/projects/hosting3m-site/docs/OPERATIONS.md) · [despliegue](../hosting3m-workspace/projects/hosting3m-site/docs/deploy/README.md) |
| Librerías | [core-auth](../hosting3m-workspace/projects/core-auth/README.md) · [ui-chat](../hosting3m-workspace/projects/ui-chat/README.md) · [ui-pdf-export](../hosting3m-workspace/projects/ui-pdf-export/README.md) · [ui-rfid-scanner](../hosting3m-workspace/projects/ui-rfid-scanner/README.md) |
| PistaHielo | [README](../hosting3m-workspace/projects/pista-hielo/README.md) (legacy, fuera de uso) |

## Backend

| Parte | Documento |
|---|---|
| Workflows de n8n | [Índice](../workflows/README.md): qué versión se usa y dónde está cada runbook |
| Contenedores, variables y scripts | [infrastructure/](../infrastructure/README.md) |
| Servidor de archivos | [upload-file](../infrastructure/upload-file/README.md) |
| Microservicios | [jwt-service](../microservices/jwt-service/README.md) · [cfdi-service](../microservices/cfdi-service/README.md) · [fea-signer-service](../microservices/fea-signer-service/README.md) (en pausa) |
| Base de datos del hotel | [Propuestas `H###`](../hosting3m-workspace/projects/hotel-erp/database/proposals/README.md) |
| Base de datos de Agro ERP | [Migraciones](../hosting3m-workspace/projects/agro-erp/README.md) y sus `NNN_RUNBOOK.md` |

## Operación del servidor (`ops/`)

| Documento | Cuándo se usa |
|---|---|
| [Publicación automática del panel](ops/panel_autodeploy/README.md) | Cómo llegan a producción `hotel-erp`, `agro-erp` y `hotel-website`; [pausarla o deshacerla](ops/panel_autodeploy/ROLLBACK.md) |
| [Respaldo diario](ops/daily_backup/README.md) | Qué se respalda, cifrado, copia en la laptop y cómo cambiarlo |
| [Respaldo por hora](ops/hourly_backup/README.md) | Copia por hora de la base de las aplicaciones |
| [Prueba de recuperación](ops/BACKUP_RESTORE_TEST.md) | Comprobar que un respaldo se puede restaurar; bitácora de pruebas |
| [Reinicio del servidor](ops/VPS_REBOOT_RUNBOOK.md) | Antes, durante y después de un reinicio planeado |
| [Endurecimiento de servicios](ops/SERVICE_HARDENING_RUNBOOK.md) y [rollback](ops/SERVICE_HARDENING_ROLLBACK.md) | `jwt-service` y `upload-file` sin privilegios |
| [Usuario de solo lectura de `jwt-service`](ops/jwt_readonly_role/README.md) | Quitarle el superusuario de la base; revisión, aplicación y rollback |
| [Límites del compose y pgvector](ops/COMPOSE_LIMITS_PGVECTOR_RUNBOOK.md) | Memoria, CPU, healthchecks e imagen fija de PostgreSQL |
| [Montajes de n8n](ops/N8N_MOUNTS_HARDENING_RUNBOOK.md) | Por qué n8n no monta el `.env` ni respaldos del panel |
| [Corrección de RFC en `cfdi-service`](ops/CFDI_RFC_FIX_RUNBOOK.md) | Runbook de un cambio puntual |

## CI y herramientas

- [Reglas de rama y checks obligatorios](ci/BRANCH_PROTECTION.md).
- [Flujo de documentación con Copilot](ai/copilot-docs-workflow.md).

## Históricos

No describen el estado actual y no se reescriben: `AUDIT_*.md` de esta carpeta, [CONTEXT_098.md](CONTEXT_098.md), `../plans/`, `../AUDIT_REPORT_*.md` y
`../propuesta_tecnica_migracion_dashboard.md`.

## Reglas para documentar

- El repositorio es **público**: sin secretos, datos de huéspedes o clientes, saldos ni detalles de acceso al servidor.
- Un cambio de comportamiento actualiza su documento en el mismo PR. Un documento nuevo se agrega a este índice o al de su proyecto.
- Lo que no se comprobó se marca con `TODO(verify)`.
- El código y su documentación describen el repositorio; el estado de producción se escribe con fecha y con quién lo verificó.
