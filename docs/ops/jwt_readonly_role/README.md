> ⛔ **NO MERGEAR A `main` HASTA COMPLETAR LAS PARTES 1 Y 2** (base de datos y servicio, verificadas con sus pruebas).
> Un merge a `main` puede llegar a producción sin más confirmación. Aquí el frontend no cambia ni depende de esto, y n8n no se toca.

# Usuario de solo lectura para `jwt-service`

Estado: **preparado y probado en contenedores locales el 2026-12-31; pendiente de aplicar en el servidor.**

## Qué cambia

| | Antes | Después |
|---|---|---|
| Usuario de PostgreSQL | `n8n_user`, superusuario: puede leer, cambiar y borrar todo | `jwt_service_ro`: solo lee 10 columnas de `users`, `user_companies` y `companys` |
| Variables del contenedor | Todo el `.env`, con la contraseña del superusuario, `N8N_ENCRYPTION_KEY` y las claves de OpenAI | Solo las 7 que usa |

- No se modifica ninguna fila de ninguna tabla. Lo nuevo en la base es el usuario y sus permisos.
- No cambia el código ni la imagen: no hay que reconstruir. `index.js` sigue leyendo `n8n_user` y `n8n_pass`; el compose les pone el usuario nuevo.
- El `.env` gana dos líneas, `JWT_DB_USER` y `JWT_DB_PASS`. La contraseña se genera en el servidor y nunca se muestra.
- **Interrupción:** unos segundos sin inicio de sesión ni validación de tokens mientras se recrea `jwt-service`. Las sesiones abiertas no se cierran.

## Parte 1. Revisión, sin cambios [servidor]

Entra con `ssh vps`. Solo lee; sirve para confirmar que producción coincide con lo que supone este runbook.

```sh
curl -fsSL https://raw.githubusercontent.com/fjpimienta/n8n-enterprise-automation-suite/develop/docs/ops/jwt_readonly_role/jwt-readonly-role.sh -o /root/jwt-readonly-role.sh
echo "cd32bcec897db1650a26b2fdf06b7bcdf157d7019312cb1c312953436bfd2032  /root/jwt-readonly-role.sh" | sha256sum -c && bash /root/jwt-readonly-role.sh check
```

Esperado: líneas `ok` e `info`, y `READY` al final. Con `DIFFERENT` o `STOP` no sigas: nada cambió.

## Parte 2. Aplicar [servidor]

```sh
bash /root/jwt-readonly-role.sh apply
```

1. Repite la revisión y copia el compose y el `.env` a `/root/backups/jwt-readonly-role` (carpeta solo para root; contiene secretos).
2. Crea el usuario y prueba su conexión desde el contenedor en uso: la consulta de inicio de sesión funciona y cambiar, borrar o leer otras columnas se rechaza (`42501`).
3. Cambia solo el bloque de `jwt-service` en el compose, comprueba que los demás servicios quedan iguales, lo recrea y lo prueba.
4. Si una prueba falla, regresa solo a la configuración anterior y termina con `STOP`.

Esperado: `OK: jwt-service connects as jwt_service_ro`. Después **inicia sesión en hotel-erp y en agro-erp**. Si las dos funcionan, el procedimiento termina aquí.

## Rollback, solo si el inicio de sesión falla [servidor]

```sh
bash /root/jwt-readonly-role.sh rollback
```

El usuario y las dos líneas del `.env` se quedan, sin uso.

## Después

- **Si la consulta de inicio de sesión usa una columna nueva**, primero hay que darle permiso (`GRANT SELECT (columna) ON tabla TO jwt_service_ro`); si no, el login responde `500`.
- **Si una migración borra y vuelve a crear** una de las tres tablas, los permisos se pierden y hay que darlos otra vez.
- **Al restaurar un respaldo en un servidor nuevo**, los volcados no incluyen usuarios ni, con `--no-privileges`, permisos: hay que crear el usuario otra vez con la
  contraseña del `.env` (el bloque SQL de `apply` en el script) antes de levantar `jwt-service`.
- **El compose del repositorio exige** `JWT_DB_USER` y `JWT_DB_PASS`: sin ellas, `docker compose` se detiene antes de tocar nada. Aplica también al entorno local.
