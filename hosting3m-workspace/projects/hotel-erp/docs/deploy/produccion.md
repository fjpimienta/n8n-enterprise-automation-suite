# Despliegue a producción del Hotel ERP

Cómo llega el Hotel ERP a su sitio de producción. Sin datos del servidor: usuarios, rutas y credenciales viven solo en
el panel de hosting y en el servidor.

## 1. Modelo

- **Sitio:** `hotelerp.hosting3m.com` (desde 2026-12-11; antes se publicaba en otro subdominio).
- **Origen:** rama `main`. El panel de hosting (Git) está en **modo manual** (leído por el dueño, 2026-12-23): lo publica
  la tarea del servidor de [`docs/ops/panel_autodeploy/`](../../../../../docs/ops/panel_autodeploy/README.md),
  encendida desde el 2026-12-23. Al publicar, una acción post-despliegue, que vive solo en el panel, instala dependencias y compila en el servidor.
- **Compilación:** configuración `production-next` (interfaz next; confirmado por el dueño 2026-12-18):

  ```sh
  npm run build -- hotel-erp --configuration production-next
  ```

- **`environment.ts`:** no está en git. El despliegue lo escribe antes de compilar en
  `projects/hotel-erp/src/environments/environment.ts`, a partir de
  [`environment.example.ts`](../../src/environments/environment.example.ts). Claves y orden:
  [environment.md](environment.md).
- **Salida:** `dist/hotel-erp/browser`.

Confirmado por el dueño (2026-12-19): el sitio está en uso desde hace varios días. Leído en el servidor el 2026-12-29: repositorio en modo manual, rama
`main`, acciones post-despliegue encendidas y clon en la carpeta `git-repo` del subdominio. El texto de la acción solo se ve en el panel.

**Subdominio anterior:** el dueño lo eliminó del panel el 2026-12-19, con respaldo previo de sus archivos fuera
del repositorio. Ya no hay otro sitio que despliegue el ERP desde `main`.

## 2. Antes de mergear a `main`

1. Un cambio que dependa de base de datos o de n8n **no llega a `main`** hasta aplicar y verificar esas partes con su
   runbook (recuadro ⛔ del `CLAUDE.md` raíz). El frontend siempre va al final.
2. Pruebas en verde: `npx ng test hotel-erp --watch=false` (CI también las corre).
3. Compilación sin errores de presupuesto: `npx ng build hotel-erp --configuration production-next`.
4. Un merge a `main` también puede publicar `hotel-website` y `agro-erp`: revisa qué más trae `develop` antes del release.

## 3. Después del despliegue

1. La compilación no contiene marcadores del demo (`demo-mock`, `demo-store`, `demo.invalid`).
2. Inicia sesión con una cuenta de la empresa de pruebas (ADMIN y no ADMIN): panel, limpieza, mantenimiento y botón de
   gasto.
3. Abre el PDF de una reserva y revisa el bloque de forma de pago.
4. La app instalada en el celular toma la versión nueva al recargar; si no, ciérrala y ábrela otra vez.

## 4. Rollback

- Revierte el merge en `main` (PR de revert) y publica de nuevo, o
- cambia temporalmente el comando de la acción a `--configuration production` (interfaz clásica), que sigue
  compilando y no depende de la interfaz next.

## Ver también

- [production-next.md](production-next.md): diferencias entre `production` y `production-next`.
- [hotel-demo-publish.md](hotel-demo-publish.md): publicación de la demo.
- Release `develop` → `main` y reglas de rama: `CLAUDE.md` raíz, sección Despliegue.
