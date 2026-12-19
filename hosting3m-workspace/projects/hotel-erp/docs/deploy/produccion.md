# Despliegue a producción del Hotel ERP

Cómo llega el Hotel ERP a su sitio de producción. Sin datos del servidor: usuarios, rutas y credenciales viven solo en
el panel de hosting y en el servidor.

## 1. Modelo

- **Sitio:** `hotelerp.hosting3m.com` (desde 2026-12-11; antes se publicaba en otro subdominio).
- **Origen:** rama `main`. El panel de hosting (Git) está en **modo automático**: cada merge a `main` descarga el
  código y una acción post-despliegue, que vive solo en el panel, instala dependencias y compila en el servidor.
- **Compilación:** configuración `production-next` (interfaz next; confirmado por el dueño 2026-12-18):

  ```sh
  npm run build -- hotel-erp --configuration production-next
  ```

- **`environment.ts`:** no está en git. El despliegue lo escribe antes de compilar en
  `projects/hotel-erp/src/environments/environment.ts`, a partir de
  [`environment.example.ts`](../../src/environments/environment.example.ts). Claves y orden:
  [environment.md](environment.md).
- **Salida:** `dist/hotel-erp/browser`.

Confirmado por el dueño (2026-12-19): el panel de `hotelerp.hosting3m.com` está en **modo automático** y el sitio
está en uso desde hace varios días. TODO(verify): comando exacto de la acción y carpeta publicada.

**Subdominio anterior:** sigue conectado a `main` en modo automático (2026-12-19), aunque ya nadie lo usa. Su acción
compilaba el proyecto `dashboard`, que ya no existe tras el renombre a `hotel-erp`, así que sus despliegues fallan o
dejan publicada una versión vieja. Recomendación: pasarlo a modo manual (o desconectarlo del repositorio) y conservar
sus archivos un tiempo como respaldo antes de eliminar el sitio.

## 2. Antes de mergear a `main`

1. Un cambio que dependa de base de datos o de n8n **no llega a `main`** hasta aplicar y verificar esas partes con su
   runbook (recuadro ⛔ del `CLAUDE.md` raíz). El frontend siempre va al final.
2. Pruebas en verde: `npx ng test hotel-erp --watch=false` (CI no las corre).
3. Compilación sin errores de presupuesto: `npx ng build hotel-erp --configuration production-next`.
4. Un merge a `main` también despliega `hotel-website` y `agro-erp`: revisa qué más trae `develop` antes del release.

## 3. Después del despliegue

1. La compilación no contiene marcadores del demo (`demo-mock`, `demo-store`, `demo.invalid`).
2. Inicia sesión con una cuenta de la empresa de pruebas (ADMIN y no ADMIN): panel, limpieza, mantenimiento y botón de
   gasto.
3. Abre el PDF de una reserva y revisa el bloque de forma de pago.
4. La app instalada en el celular toma la versión nueva al recargar; si no, ciérrala y ábrela otra vez.

## 4. Rollback

- Revierte el merge en `main` (PR de revert) y deja que el panel despliegue, o
- cambia temporalmente el comando de la acción a `--configuration production` (interfaz clásica), que sigue
  compilando y no depende de la interfaz next.

## Ver también

- [production-next.md](production-next.md): diferencias entre `production` y `production-next`.
- [hotel-demo-publish.md](hotel-demo-publish.md): publicación de la demo.
- Release `develop` → `main` y reglas de rama: `CLAUDE.md` raíz, sección Despliegue.
