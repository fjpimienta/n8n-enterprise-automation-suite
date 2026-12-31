# jwt-service

Servicio interno (Node.js + Express) que emite y verifica los JWT de la suite. Es la pieza que firma los tokens
del Auth Gateway: los workflows de [`workflows/01-auth-jwt-gateway`](../../workflows/01-auth-jwt-gateway/README.md)
reciben las peticiones públicas y llaman a este servicio por la red interna de Docker. No publica puertos
(`expose`, sin `ports`, en `infrastructure/docker-compose.yml`).

## Endpoints

| Endpoint | Autenticación del llamador | Qué hace |
|---|---|---|
| `POST /generate-token` | `internal_secret` en el cuerpo, igual a `INTERNAL_SECRET` (si no, `403`) | Recibe `user`, `pass`, `system_id` y, opcional, `id_company`. Busca al usuario en `users` + `user_companies` (solo membresías activas) + `companys`. |
| `POST /verify-token` | header `internal_secret`, igual a `INTERNAL_SECRET` (si no, `403`) | Verifica el `Authorization: Bearer <token>` y responde `{valid, user, role, id_company}`; `401` si falta o no es válido. |

Respuestas de `/generate-token`:

- `400` si `user` o `pass` faltan o no son texto; `404` si el usuario no existe o no tiene empresas activas;
  `401` si la contraseña no coincide; `500` ante un error de base de datos.
- Con más de una empresa y sin `id_company`: `{status: "select_company", data: {companies}}` para que la app pida
  elegir.
- Con una empresa elegida (o una sola): `{status: "success", data: {token, role, id_company, company, companies}}`.
  `companies` siempre trae la lista completa para que el frontend reemplace la de una sesión anterior.
- `403` si el `id_company` pedido no está entre las empresas activas del usuario.

El token lleva `user`, `name`, `id_company`, `role` y `system_id`, y vence en **8 horas**. Se firma con HS256 (el valor por
defecto de `jsonwebtoken`) y `JWT_SECRET`: quien tenga ese secreto puede emitir tokens válidos.

## Comportamiento que conviene saber

- **Contraseñas:** acepta hashes bcrypt (`$2…`) y, si no coinciden, compara con SHA-256 **sin sal** (el formato que
  escriben hoy los gateways CRUD; ver la deuda en el `CLAUDE.md` raíz).
- **Límites de peticiones:** `/generate-token` 20 intentos por 15 minutos; `/verify-token` 10 000 por minuto
  (uso máquina a máquina). `trust proxy` está activado.
- **CORS:** lista fija de orígenes en `index.js`, solo `POST`.
- **Arranque:** el proceso termina si falta `JWT_SECRET` o `INTERNAL_SECRET`. Escucha en el puerto `4000` (fijo en
  el código).

## Variables de entorno

| Variable | Uso |
|---|---|
| `JWT_SECRET` | Firma y verificación de los tokens. Se rota junto con n8n y `upload-file` (ver `CLAUDE.md` raíz). |
| `INTERNAL_SECRET` | Secreto compartido con los workflows que llaman al servicio. |
| `n8n_host`, `n8n_hosting3m_db`, `port_db` | Servidor, base y puerto de PostgreSQL (vienen del `.env` de `infrastructure/`). |
| `n8n_user`, `n8n_pass` | Usuario de PostgreSQL. El compose les pone `JWT_DB_USER` y `JWT_DB_PASS`: un usuario que solo lee las columnas del inicio de sesión. En el servidor, pendiente de aplicar con su [runbook](../../docs/ops/jwt_readonly_role/README.md). |

Nunca pegues los valores en chats o logs; usa `****`.

## Build y despliegue

- Imagen `node:24-alpine`, `npm ci --omit=dev`, expone `4000`.
- En `infrastructure/docker-compose.yml` no se monta código: la imagen lleva `index.js` y `package.json`, así que **todo** cambio exige
  reconstruirla (`./deploy.sh jwt-service`). Corre sin privilegios y con el sistema de archivos en solo lectura
  ([runbook](../../docs/ops/SERVICE_HARDENING_RUNBOOK.md)).
- Reconstrucción y prueba de humo (un login real): sección "Backend service rebuilds" del `CLAUDE.md` raíz.

## Pendientes

- ⏳ No tiene pruebas automatizadas ni job de CI propio.
- ⏳ Al arrancar escribe en el log el host, el usuario, la base y el puerto de PostgreSQL (no la contraseña).
  Conviene quitarlo en un PR de código aparte.
