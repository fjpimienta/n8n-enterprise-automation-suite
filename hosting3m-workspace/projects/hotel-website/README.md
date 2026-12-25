# Hotel San José: sitio web público (`hotel-website`)

Sitio público del Hotel San José, en Playas de Catazajá, Chiapas: <https://sanjose.hosting3m.com>. Presenta el hotel, sus
habitaciones y tarifas, y lleva al visitante a WhatsApp o al teléfono para consultar disponibilidad.

Es una sola página en Angular 21 y Tailwind CSS v4. Se genera como HTML estático al compilar: en producción no hay un
servidor Node.

## Documentación

| Documento | Para quién | Contenido |
|---|---|---|
| Este README | Todos | Estado, instalación, comandos y pendientes |
| [ARCHITECTURE.md](ARCHITECTURE.md) | Desarrollo | Estructura, build, contratos con n8n, recursos, estilos y accesibilidad |
| [docs/OPERACION.md](docs/OPERACION.md) | Dueño y soporte | Publicar, comprobar, regresar a la versión anterior, cambiar tarifas o fotos y atender fallas |
| [CLAUDE.md](CLAUDE.md) | Asistente y desarrollo | Reglas que no se deben romper |
| [CHANGELOG.md](CHANGELOG.md) | Todos | Lista de cambios |
| [docs/changes/2026-12-24_mejoras-del-sitio.md](docs/changes/2026-12-24_mejoras-del-sitio.md) | Todos | Registro de las mejoras del 24 de diciembre de 2026: qué, por qué y con qué resultado |

## Estado de cada función

Revisado en el código el 2026-12-25 (hora UTC).

| Función | Estado | Detalle |
|---|---|---|
| Página informativa | Activa | Secciones `#esencia`, `#amenidades`, `#habitaciones` y `#contacto` |
| Contacto por WhatsApp y teléfono | Activo | Botón «Consultar por WhatsApp», enlace para llamar y botón flotante |
| Chat de atención (`ui-chat`) | ⚠️ **Visible, pero no envía mensajes** | Ver [Pendientes](#pendientes), punto 1 |
| Reserva en línea | Deshabilitada | `bookingEnabled = false` y bloqueo en `searchAvailability()` |
| Reseñas | Deshabilitadas | `reviewsEnabled = false` |
| Pagos en línea y otros idiomas | No existen | Solo son ideas a futuro |

No actives la reserva ni las reseñas sin la aprobación del dueño y sin probar el flujo completo. Los requisitos están en
[ARCHITECTURE.md, sección 5](ARCHITECTURE.md#5-funciones-deshabilitadas).

## Instalación local

Todos los comandos se corren desde `hosting3m-workspace/`, con Node 22 (la versión del CI).

**1. Instala las dependencias:**

```bash
npm ci
```

**2. Crea los archivos de entorno.** No están en el repositorio. Se necesitan **los dos**, porque `app.ts` importa
`environment.ts`, `app.config.ts` importa `environment.prod.ts` y `angular.json` no define `fileReplacements`.

Estos valores ficticios sirven para compilar y probar sin tocar producción. Si ya tienes esos archivos, no corras el
bloque: los reemplaza.

```bash
mkdir -p projects/hotel-website/src/environments
for f in environment.ts environment.prod.ts; do
cat > projects/hotel-website/src/environments/$f <<'EOF'
export const environment = {
  production: false,
  apiUrl_ai: 'https://example.invalid/ai',
  apiUrl_public: 'https://example.invalid/public',
  apiUrl_crud: 'https://example.invalid/crud',
};
EOF
done
```

| Clave | La usa | Para qué |
|---|---|---|
| `apiUrl_ai` | `app.config.ts` | Webhook del chat |
| `apiUrl_public` | `app.ts` | Disponibilidad y pre-reserva (código inactivo) |
| `apiUrl_crud` | `app.ts` | Reseñas (código inactivo) |

⚠️ Con las URL reales, el sitio local usa n8n y la base de datos de **producción**. No las uses para probar.

**3. Trabaja:**

```bash
npx ng serve hotel-website                                # desarrollo
npx ng build hotel-website --configuration production     # obligatorio antes de cada PR
npx ng test hotel-website --watch=false                   # pruebas
```

No hace falta compilar `ui-chat` antes: `tsconfig.json` la toma de su código fuente.

### Resultado esperado

- **Build:** termina bien, con un aviso porque el CSS del chat pasa de 4 kB (4.16 kB, en `ui-chat`). El resultado queda en
  `dist/hotel-website/browser`.
- **Pruebas:** 11 de 12 pasan. Falla `should render title`, que busca el texto de ejemplo `Hello, hotel-website`. Es una
  prueba desactualizada; no la desactives, corrígela (pendiente 2). El CI compila este sitio, pero **no corre sus pruebas**.

## Cómo se trabaja un cambio

1. Crea una rama desde `develop` y abre un PR a `develop`, con commits `tipo(hotel-website): ...` en inglés.
2. Corre el build de producción y las pruebas. Si agregas una dependencia, mide también la memoria del build
   ([cómo medirla](docs/OPERACION.md#memoria-del-build)).
3. El dueño integra el PR y después el release `develop` → `main`. **El merge a `main` publica el sitio solo.** Los comandos
   están en [docs/OPERACION.md](docs/OPERACION.md#1-publicar-un-cambio).

## Pendientes

1. **El chat no envía mensajes.** Al escribir, responde «Selecciona una empresa activa para enviar tu mensaje» y no llama a
   n8n. `AiService` de `ui-chat` exige una empresa activa (`TenantService` de `core-auth`) y este sitio, que no tiene inicio
   de sesión, nunca la define. Comprobado el 2026-12-25 con el build de producción en local; `main` tiene el mismo código.
   La solución define qué empresa se envía y puede tocar `ui-chat`, que usan otras apps: **requiere decisión del dueño**.
2. **Prueba desactualizada:** `should render title` falla siempre y puede ocultar una falla real.
3. **Saltos de diseño (CLS):** 0.113 en PageSpeed móvil; lo recomendado es 0.1 o menos.
4. **Contraste del título del chat:** 3.6:1; el mínimo es 4.5:1. El estilo es de `ui-chat`: revisar antes a qué apps afecta.
5. **Límite de memoria para la publicación automática:** un build pesado todavía puede dejar sin memoria al servidor. Toca el
   servidor y las otras apps, fuera de este proyecto.
6. **Fotos originales publicadas:** los tres `IMG2026*.jpg` (5.8 MB) están en `public/images`, así que se publican aunque la
   página no los descarga. Podrían guardarse fuera de `public/`.

## Ideas a futuro

Sin fecha ni compromiso: reactivar la reserva en línea, pagos por n8n, inglés y español, y pruebas A/B de la portada.

## Autor

**Francisco Jesus Pérez Pimienta**, Senior Systems Architect & Project Lead, Hosting3M Automation Suite.
