# Infraestructura

Contenedores que sostienen la suite en el servidor, sus variables y sus scripts. Describe el repositorio al 2026-12-29; el servidor puede diferir: compara su
compose con [`docker-compose.yml`](docker-compose.yml) antes de cambiar algo.

## Servicios

| Servicio | Contenedor | Qué hace | Acceso |
|---|---|---|---|
| `n8n` | `n8n-enterprise-core` | Workflows, webhooks y gateways CRUD. Imagen propia: [`Dockerfile.n8n`](Dockerfile.n8n) (n8n 2.29.0 más `jsonwebtoken`) | Solo `127.0.0.1`; el proxy del panel lo publica por HTTPS |
| `postgres` | `n8n-enterprise-db` | PostgreSQL 15 con pgvector, imagen fija por digest | Solo red interna |
| `jwt-service` | `n8n-jwt-service` | Firma y verifica los tokens ([README](../microservices/jwt-service/README.md)) | Solo red interna |
| `cfdi-service` | `n8n-cfdi-service` | Lee CFDI 4.0 ([README](../microservices/cfdi-service/README.md)) | Solo red interna |
| `fea-signer-service` | `n8n-fea-signer` | Firma PAdES. **En pausa**: solo arranca con `--profile fea` ([README](../microservices/fea-signer-service/README.md)) | Solo red interna |
| `upload-file` | `upload-file` | Servidor de archivos, con su propio compose ([README](upload-file/README.md)) | Solo `127.0.0.1`; el proxy del panel lo publica |

Una sola instancia de PostgreSQL guarda dos bases: la de n8n (`n8n_db`: workflows, credenciales cifradas y ejecuciones) y la de las aplicaciones (`hosting3m_db`).

> ⚠️ La carpeta de datos de PostgreSQL se llama `postgres_db_backup`, pero es la base **viva**. Nunca la borres.

## Variables (`.env`)

El archivo `.env` vive solo en el servidor y está en `.gitignore`. Aquí van los nombres, nunca los valores.

| Grupo | Variables |
|---|---|
| Dominio y puertos | `DOMAIN_NAME`, `SUBDOMAIN`, `GENERIC_TIMEZONE`, `port`, `port_db`, `port_jwt` |
| Rutas | `PROJECT_ROOT`, `LOGS_PATH` |
| Base de datos | `n8n_db`, `n8n_user`, `n8n_pass`; `jwt-service` usa además `n8n_host`, `n8n_hosting3m_db`, `JWT_DB_USER` y `JWT_DB_PASS` ([usuario de solo lectura](../docs/ops/jwt_readonly_role/README.md)) |
| Secretos compartidos | `JWT_SECRET` e `INTERNAL_SECRET`: el mismo valor en `n8n`, `jwt-service` y `upload-file`; se rotan juntos |
| Otros secretos | `N8N_ENCRYPTION_KEY`, `CFDI_SERVICE_TOKEN`, `OPENAI_API_KEY`, `OPENAI_API_KEY_IMMS`, `FIEL_PASSWORD` (solo con el perfil `fea`) |
| Alertas | `NTFY_ALERT_URL`, de la versión anterior del [Global Error Handler](../workflows/00-global-error-handler/README.md); la actual avisa por correo |

- Sin `N8N_ENCRYPTION_KEY`, un respaldo de `n8n_db` no sirve para recuperar las credenciales. El respaldo diario incluye el `.env`, cifrado.
- `docker restart` **no** relee el `.env`: hay que recrear el contenedor. Lecciones de rotación: [`CLAUDE.md`](../CLAUDE.md), sección "Despliegue".

## Desplegar un servicio

[`deploy.sh`](../deploy.sh), en la raíz del repositorio, es el camino documentado:

```sh
./deploy.sh <servicio> [<servicio>...]
```

1. Se niega si hay cambios locales o si el servicio no existe.
2. Pide escribir `deploy` para continuar.
3. Trae `main` con `git pull --ff-only`.
4. Etiqueta la imagen en uso para poder volver, reconstruye y recrea **solo** los servicios pedidos.
5. Muestra el estado, el registro y los comandos exactos de rollback.

Antes de usarlo, compara el compose del servidor con el del repositorio. Después, prueba el servicio: un inicio de sesión real para `jwt-service`; subir y abrir
un archivo para `upload-file`. CI no prueba estos dos servicios.

## Scripts de esta carpeta

| Script | Qué hace | Uso |
|---|---|---|
| [`maintenance.sh`](maintenance.sh) | Conserva 5 respaldos `.tar.gz` antiguos y limpia caché, imágenes huérfanas y **contenedores detenidos** de Docker | Con cuidado: revisa `docker ps -a` antes |
| [`update_n8n.sh`](update_n8n.sh) | Copia la carpeta de datos, reconstruye n8n y levanta **todos** los servicios | Anterior a `deploy.sh`; prefiere `deploy.sh n8n` |
| [`rollback_n8n.sh`](rollback_n8n.sh) | Detiene todo, **borra la carpeta de datos viva** y extrae el `.tar.gz` más reciente | ⛔ No usar sin aprobación del dueño y un respaldo reciente comprobado |
| `wait-for-postgres-n8n.sh`, `wait-for-services.sh` | Esperan a PostgreSQL antes de iniciar n8n | El compose y el Dockerfile actuales no los usan |
| [`custom/init-blob.js`](custom/init-blob.js) | Compatibilidad de `Blob` y `File` en n8n | Se monta con la carpeta `custom` |
| [`nginx/nginx.conf`](nginx/nginx.conf) | Ejemplo saneado del proxy del panel | Solo referencia: el panel genera el real |

⚠️ `update_n8n.sh` copia los archivos de PostgreSQL con la base encendida, así que esa copia puede no ser recuperable, y es la que restaura `rollback_n8n.sh`. Para
recuperar datos usa los volcados del [respaldo diario](../docs/ops/daily_backup/README.md) y la [prueba de recuperación](../docs/ops/BACKUP_RESTORE_TEST.md).

## Runbooks relacionados

[Índice de operación](../docs/README.md#operación-del-servidor-ops): reinicio del servidor, límites y pgvector, montajes de n8n y endurecimiento de servicios.
