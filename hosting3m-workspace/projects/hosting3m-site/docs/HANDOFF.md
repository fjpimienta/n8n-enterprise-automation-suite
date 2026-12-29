# Guía de traspaso: sitio hosting3m.com (`hosting3m-site`)

Para quien recibe el mantenimiento del sitio público de Hosting3M. Cubre **solo este sitio**; los demás proyectos del
repositorio (ERP hotelero, Agro ERP, workflows de n8n, etc.) se entregan por separado y no se tocan desde aquí.

> El repositorio es **público**. Aquí no van contraseñas, tokens, usuarios de servidor, rutas del servidor, IDs internos,
> nombres de clientes, precios internos ni datos bancarios. Las credenciales se entregan por un gestor de contraseñas, nunca por chat ni en un archivo.

Prompt para empezar con un asistente de IA: [`docs/STARTER_PROMPT.md`](STARTER_PROMPT.md).

## 1. Qué es el sitio

- Sitio de marketing estático en Angular 21 + Tailwind 4, prerenderizado (cada ruta sale como HTML con su título, descripción y datos estructurados).
- Sin backend propio: el navegador solo llama tres webhooks públicos de n8n (`v6/contact`, `v6/news`, `v6/plans`). Sus exports están en
  `workflows/02-leads-contact/v6/` (contacto y planes) y `workflows/03-rag-news-intelligence/v6/` (noticias). Cambiar esos workflows es trabajo de n8n, fuera de este traspaso, salvo acuerdo.
- Páginas: home (`#sistemas`, `#diagnostico`), `/jornada`, `/erp-hotelero`, `/agro-erp`, `/paginas-web-merida`, `/automatizacion-con-ia`,
  `/vps-administrado`, `/asesoria-tecnologica-merida`, el artículo `/registro-electronico-de-jornada-laboral-2027`, `/portfolio`, `/fjpimienta` y las páginas legales.
  Mapa de páginas y de dónde sale cada texto: `CLAUDE.md` de esta carpeta, sección "Pages and where their copy lives".
- Analítica: GA4 solo después de que el visitante acepta cookies; eventos de conversión listados en `CLAUDE.md` ("Analytics events").

## 2. Orden de lectura (primer día)

1. [`docs/README.md`](README.md): índice; dice qué leer según la tarea.
2. [`README.md`](../README.md) de esta carpeta: páginas y enlaces.
3. [`CLAUDE.md`](../CLAUDE.md) de esta carpeta: **reglas duras**, reglas de contenido, comandos, lecciones aprendidas. Es el documento más importante.
4. [`docs/BUSINESS-FACTS.md`](BUSINESS-FACTS.md) y [`docs/OPERATIONS.md`](OPERATIONS.md): datos publicados, decisiones pendientes y guía diaria. Para el detalle, [`docs/deploy/README.md`](deploy/README.md): cómo se libera (sección 3.0) y cómo se publica en producción (3.1), rollback y qué no hacer.
5. [`docs/content/jornada-legal.md`](content/jornada-legal.md): hechos legales que el texto de Jornada debe respetar.
6. Registros de cambios: [`docs/changes/`](changes/) (lanzamiento de noviembre y trabajo de diciembre).
7. Del repositorio raíz: `CONTRIBUTING.md` (commits, secretos) y la sección "Despliegue" del `CLAUDE.md` raíz.
8. Referencia, solo si hace falta: `docs/phase-4/cutover-runbook.md` (Cloudflare, cabeceras, SEO, pruebas de humo).

## 3. Accesos que hay que entregar

Solo nombres genéricos. Marca cada uno cuando el nuevo responsable confirme que entra. Al terminar el traspaso, el dueño revisa quién conserva acceso
y rota lo que se haya compartido.

| Acceso | Para qué | Nivel sugerido |
|---|---|---|
| GitHub: colaborador del repositorio | ramas, PRs, revisar CI | escritura; sin permiso para saltarse las reglas de rama |
| Panel de hosting (Plesk) de la suscripción del sitio | traer la rama `deploy/prod` (fetch y deploy) | solo esa suscripción |
| SSH al servidor | rollback, pausar la tarea automática o publicar a mano si falla | solo si el nuevo responsable va a operar el servidor; publicar no lo requiere: basta el merge a `main` |
| Cloudflare (zona del dominio) | purgar caché, revisar reglas, Turnstile | rol limitado a caché y lectura si es posible |
| Google Analytics 4 (propiedad del sitio) | ver conversiones, marcar eventos clave | editor |
| Google Search Console | indexación, sitemap | usuario completo |
| Perfil de empresa en Google | reseñas, datos del negocio | administrador o gerente |
| Páginas de empresa en Facebook y LinkedIn | publicar y responder | editor |
| Editor de n8n | solo si se cambian los webhooks de contacto, noticias o planes | por acuerdo aparte |
| Registro del dominio / DNS | renovaciones y DNS | normalmente se queda con el dueño |
| WhatsApp de soporte | lo atiende el negocio | no se entrega con el sitio |

## 4. Cómo se trabaja

- Todo cambio va en una **rama nueva** con PR a `develop`. Nunca se escribe directo en `develop` ni en `main` (las reglas de rama lo impiden).
- Commits en inglés con Conventional Commits y alcance: `feat(hosting3m-site): ...`, `fix(hosting3m-site): ...`, `docs(hosting3m-site): ...`.
  El texto que ve el visitante va en español de México.
- **Liberar es publicar:** desde el 2026-12-21, un merge de `develop` a `main` con cambios del sitio llega solo a producción (tarea del servidor;
  `docs/deploy/README.md`, sección 10). Lo hace quien tenga permiso de merge.
  Antes de liberar, revisar qué más lleva `develop`: un merge a `main` también despliega otras apps de la suite (sección 3.0 del runbook).
- Tras cada release, `develop` queda atrás de `main`: primero un PR de sincronización `main` → `develop`, luego el release.
- El CI espera la versión nueva en el sitio, purga la caché de Cloudflare y corre las pruebas de humo (`verify-live`): si falla, revísalo.
- Publicar a mano es solo el respaldo si la tarea falla: `docs/deploy/README.md`, sección 3.1.

## 5. Reglas que no se rompen (resumen; el detalle está en `CLAUDE.md`)

- Nada de secretos en el repo ni en el build (solo la clave pública de Turnstile).
- No inventar precios, clientes, testimonios, certificaciones ni promesas de servicio. Los precios de planes salen del catálogo, nunca de una plantilla.
- Jornada: sin precio en el sitio, funciones en desarrollo marcadas así, fechas legales según `docs/content/jornada-legal.md`.
- Las guardas del build de producción (`TODO_` y marcas legales) **no se debilitan** para que pase un build.
- No tocar `/webcard` ni `/g` en el servidor, no usar `--delete` en la copia, no publicar un artefacto que no salió de CI.
- Cada página nueva va al `sitemap.xml` y cada cambio de página actualiza su `lastmod`.

## 6. Primer día, sin tocar producción

Desde `hosting3m-workspace/`:

```sh
npm ci
npx ng serve hosting3m-site                       # API simulada
npm test -- hosting3m-site --watch=false
PLANS_SKIP_FETCH=1 node projects/hosting3m-site/scripts/build.mjs --configuration production
```

Si las tres cosas funcionan, abre un PR pequeño de prueba (por ejemplo, una corrección de texto) para recorrer el ciclo completo con el dueño.

## 7. Estado y pendientes al momento del traspaso

Las decisiones pendientes están en [`BUSINESS-FACTS.md`](BUSINESS-FACTS.md), sección 5; el detalle histórico, en `docs/changes/`, y las lecciones, en la sección "Lessons" de `CLAUDE.md`.
Actualiza esta guía si cambia el flujo o la lista de accesos.

## 8. Checklist de entrega

- [ ] El nuevo responsable leyó las secciones 2 y 5.
- [ ] Accesos de la sección 3 entregados por gestor de contraseñas y probados.
- [ ] Corrió la sección 6 en su equipo.
- [ ] Hizo un PR de prueba, lo liberó y lo publicó acompañado del dueño (o lo publicó el dueño).
- [ ] Sabe a quién avisar si algo falla en producción y cómo hacer rollback (`docs/deploy/README.md`, sección 5).
- [ ] El dueño revisó qué accesos quedan activos y rotó los compartidos.
