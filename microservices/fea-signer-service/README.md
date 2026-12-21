# fea-signer-service

Servicio interno en .NET 10 (ASP.NET Core minimal API) que firma digitalmente un PDF con un certificado y su llave
privada montados en el contenedor. Usa iText 9 con el adaptador de BouncyCastle. Proyecto en
[`FeaSignerAPI/`](FeaSignerAPI/).

> ⏸️ **Propuesta pausada, no en operación** (confirmado por el dueño el 2026-12-21). Es una propuesta para firmas
> digitales que no se ha echado a andar; ningún workflow ni aplicación del repositorio lo llama. Se retoma solo si se
> decide comercializarlo.
>
> En `infrastructure/docker-compose.yml` está en el perfil `fea` (desde 2026-12-21): `docker compose up`, `build` y
> `deploy.sh` lo omiten, y solo se construye o arranca con `docker compose --profile fea ...`. El perfil no detiene un
> contenedor que ya exista. **Estado en el VPS (2026-12-21):** el compose del VPS ya tiene el perfil `fea` (respaldo
> `docker-compose.yml.bak-20261221`) y el contenedor `n8n-fea-signer` se detuvo y se quitó. La imagen
> `infrastructure-fea-signer-service` y el certificado en `./certs/fea` siguen en el servidor.

## Endpoint

| Endpoint | Cuerpo | Respuesta |
|---|---|---|
| `POST /api/sign/internal` | `multipart/form-data` con un campo `pdf` | El PDF firmado (`application/pdf`, nombre `sellado_<archivo>`). `400` si falta `pdf`; `500` si faltan el certificado, la llave o la contraseña, o si falla la firma. |

- La firma es invisible y separada (`SignDetached`, SHA-256, estándar CMS), en modo *append*, así que no altera las
  firmas previas del PDF.
- La llave `.key` debe venir cifrada (PKCS#8); una contraseña incorrecta termina en `500`.
- **El endpoint no pide autenticación.** Su única protección es estar solo en la red interna de Docker (sin `ports`
  en el compose). No lo publiques en nginx ni en otro proxy sin agregar antes autenticación.
- En modo `Development` expone además el documento OpenAPI (`MapOpenApi`).

## Configuración

| Variable | Valor por defecto | Uso |
|---|---|---|
| `FIEL_CER_PATH` | `/app/certs/csd.cer` | Certificado público |
| `FIEL_KEY_PATH` | `/app/certs/csd.key` | Llave privada cifrada |
| `FIEL_PASSWORD` | — (obligatoria) | Contraseña de la llave. Nunca la pegues en chats ni logs; usa `****`. |

En el compose los certificados se montan en solo lectura (`./certs/fea:/app/certs:ro`) y el contenedor tiene un límite de
1 CPU y 512 MB.

## Build

- Dockerfile de dos etapas: `mcr.microsoft.com/dotnet/sdk:10.0-alpine` para compilar y `aspnet:10.0-alpine` para
  ejecutar, con un usuario sin privilegios. Escucha en `8080` (`ASPNETCORE_URLS`).
- `dotnet-install.sh` es el script oficial de instalación del SDK de .NET, para compilar fuera de Docker.

## Pendientes

- ⏳ Confirmar si el servicio está en uso y quién lo llama.
- ⏳ No tiene pruebas automatizadas ni job de CI.
- ⏳ `FeaSignerAPI.http` todavía apunta a la plantilla `/weatherforecast`, que no existe en el código.
- ⏳ Ante un error de firma responde el mensaje de la excepción (`detail`) al llamador.
