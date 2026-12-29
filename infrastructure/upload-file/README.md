# Servidor de archivos (`upload-file`)

Servicio interno (Node.js 22 y Express) que guarda y entrega los archivos de la suite, incluidas fotos de identificación de huéspedes. Toda subida y toda
lectura exigen autenticación. Código: [`app/server.js`](app/server.js).

## Endpoints

| Endpoint | Autenticación | Qué hace |
|---|---|---|
| `POST /upload` | Sí | Recibe un archivo en el campo `file` (`multipart/form-data`) y lo guarda con un nombre aleatorio |
| `GET /uploads/<archivo>` | Sí | Entrega el archivo |
| `GET /` | No | Responde un texto fijo; lo usa el healthcheck |

**Autenticación**, cualquiera de las dos:

- `Authorization: Bearer <token>`: un JWT de la suite, firmado con `JWT_SECRET`.
- `x-internal-secret`: el valor de `INTERNAL_SECRET`, para llamadas entre servicios.

Respuesta de una subida correcta: `status`, `filename`, `original_name`, `mime_type`, `size_bytes`, `sha256_hash`, `uploaded_by` y `url`.

| Código | Motivo |
|---|---|
| `400` | No llegó el archivo o el formulario es inválido |
| `401` | Falta la autenticación, o el token no es válido o venció |
| `413` | El archivo pasa de 25 MB |
| `415` | Extensión bloqueada: páginas, SVG, scripts y ejecutables |
| `429` | Más de 100 solicitudes en 15 minutos desde la misma IP |

## Límites que conviene saber

- **La empresa la revisa la aplicación, no este servicio.** Guarda archivos con un nombre aleatorio de 64 caracteres; cada aplicación debe mostrar solo los enlaces
  de su empresa y no publicarlos fuera de ella.
- La validez del acceso depende del vencimiento del token (8 horas).
- No hay endpoint para borrar ni para listar.
- Los archivos se entregan como datos inertes (`nosniff` y una política que impide ejecutar scripts).

## Configuración

`JWT_SECRET` e `INTERNAL_SECRET` son obligatorias, con el mismo valor que en `n8n` y `jwt-service`; sin ellas el servicio no arranca. Se rotan juntas
([`CLAUDE.md`](../../CLAUDE.md)). Nunca escribas sus valores en el repositorio ni en un chat.

El contenedor corre sin privilegios (uid 1000), con el sistema de archivos en solo lectura. La carpeta de archivos es un montaje del servidor que debe pertenecer al uid 1000.

## Desplegar y comprobar

Usa su propio [`docker-compose.yml`](docker-compose.yml):

```sh
./deploy.sh upload-file      # desde la raíz del repositorio
```

Después, sube un archivo desde una aplicación y ábrelo. No tiene pruebas automatizadas en CI.

**Respaldo:** los archivos van en el [respaldo diario](../../docs/ops/daily_backup/README.md) desde el 2026-12-26.
