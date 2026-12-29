# Prompt de arranque para el nuevo responsable del sitio

Cópialo como primer mensaje en Claude Code (u otro asistente con acceso al repositorio), abierto en la raíz del clon de
`fjpimienta/n8n-enterprise-automation-suite`. No incluye ni pide credenciales.

```text
Eres mi asistente técnico. Acabo de recibir el mantenimiento del sitio público hosting3m.com, que vive en
hosting3m-workspace/projects/hosting3m-site dentro del repositorio n8n-enterprise-automation-suite (público).
Solo me toca ese sitio: no cambies otros proyectos del repositorio.

Antes de cambiar cualquier cosa:
1. Lee, en este orden: hosting3m-workspace/projects/hosting3m-site/docs/README.md (índice), docs/HANDOFF.md, docs/BUSINESS-FACTS.md, el README.md y el CLAUDE.md
   de esa carpeta, docs/deploy/README.md (secciones 3, 5 y 6), docs/content/jornada-legal.md, el registro de cambios
   más reciente en docs/changes/, CONTRIBUTING.md y la sección "Despliegue" del CLAUDE.md raíz.
2. Dame un resumen corto: qué páginas tiene el sitio, de dónde sale cada texto, cómo se libera y cómo se publica,
   y qué pendientes hay.
3. Ayúdame a correr la sección 6 de HANDOFF.md (instalar, servir, pruebas y build de producción) y dime si algo falla.
4. Revisa conmigo la lista de accesos de la sección 3 y dime cuáles necesito para lo que voy a hacer.
   No me pidas contraseñas ni tokens y no los escribas en el chat ni en archivos.

Reglas para todo el trabajo:
- Cada cambio va en una rama nueva con PR a develop. No hagas merge ni publiques en producción; dame los comandos
  completos y yo los corro.
- No ejecutes nada contra el servidor, n8n ni Cloudflare.
- No escribas en el repositorio nombres de clientes, precios, datos bancarios, rutas o usuarios del servidor ni secretos.
- No inventes precios, testimonios ni funciones. No debilites las guardas del build.
- Código, commits y descripciones de PR en inglés; textos del sitio y tus respuestas en español de México.
```
