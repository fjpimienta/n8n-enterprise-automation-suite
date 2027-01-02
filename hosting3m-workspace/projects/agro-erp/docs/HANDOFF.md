# Guía de traspaso: Agro ERP (`agro-erp`)

Para quien recibe el mantenimiento de Agro ERP, el sistema de ganadería y palma de aceite. Cubre **solo este proyecto**
(la app Angular, sus migraciones y los workflows de sus agentes). Los demás proyectos del repositorio (sitio hosting3m.com,
Hotel ERP, `hotel-website`, etc.) se entregan por separado y no se tocan desde aquí.

> El repositorio es **público**. Aquí no van contraseñas, tokens, usuarios de servidor, rutas del servidor, IDs internos,
> nombres de clientes, ranchos o productores, CURP, RFC, aretes reales, correos, montos ni precios. Las credenciales se
> entregan por un gestor de contraseñas, nunca por chat ni en un archivo.

Prompt para empezar con un asistente de IA: [`STARTER_PROMPT.md`](STARTER_PROMPT.md).

## 1. Qué es el sistema

- App web en Angular 21 (standalone y signals, Tabler UI) con dos dominios según la empresa activa:
  - **Ganadería** (`/ganaderia`): tablero, inventario del hato, pesajes, palpaciones, gastos, ventas con autorización,
    movimientos SENASICA-REEMO, cumplimiento por UPP (`/cumplimiento`).
  - **Palma de aceite** (`/agricultura`): plantaciones, lotes, filas y conteos, gastos y ventas desde CFDI.
  - **Administración** (`/admin`): empresas, UPP y lotes, personal, catálogos, precios de referencia, autorizaciones.
- **Está en producción con datos reales** desde noviembre de 2026. Los clientes no se nombran en el repo.
- **Dos agentes de IA** (Chat Web y WhatsApp) registran y consultan por texto o voz. Viven en n8n
  (`workflows/09-MCP-Agent-Cattle/v6/`): `v6/ai/chat cattle`, `v6/WhatsApp Agent Cattle`, `v6/MCP Server Cattle` y
  workflows auxiliares. Sus prompts son largos y casi iguales: un cambio en uno casi siempre va en el otro.
- **Sin backend propio en la app:** datos por el gateway `v6/CRUD` de n8n (membresía en `user_companies`, tenant por
  `id_company`), token vía `core-auth`, archivos por `upload-file` y CFDI por `microservices/cfdi-service`.
  Los errores de la base llegan como HTTP 200 con `error: true`, las listas vacías como `data: [{}]` y los números
  como texto.
- **La lógica de negocio vive en la base** (procedimientos `sp_*`, vistas `vw_*`, migraciones numeradas en
  `database/migrations/`, la última es la 132). Cada migración reciente tiene SQL, rollback, `state_check`, pruebas y `NNN_RUNBOOK.md`.
- **PWA con lectura sin conexión** del inventario y PIN de desbloqueo; sin conexión solo se
  capturan mensajes del chat y, en las empresas de pruebas, conteos y gastos de palma (migración 130). La cola de ganado (131) es solo para la empresa 3.

## 2. Orden de lectura (primer día)

El mapa completo, con qué leer según la tarea, es el [índice](README.md). Después del primer día, empieza siempre ahí.

1. [`README.md`](../README.md): funciones, rutas y guardas, cómo se determina el tenant, inventario de migraciones.
2. [`CLAUDE.md`](../CLAUDE.md) del proyecto: **reglas duras** (numeradas 1 a 22), contrato Meta-CRUD, deuda y matriz de
   autorización de eventos. Es el documento más importante y es largo: lee completas las reglas 1 a 7, 10, 16, 17 y 20,
   y el resto por tema cuando lo toques.
   Junto con él, [`docs/REGLAS-DE-NEGOCIO.md`](REGLAS-DE-NEGOCIO.md): qué permite el sistema y qué falta decidir.
3. [`docs/ARCHITECTURE.md`](ARCHITECTURE.md) y [`docs/DATABASE_SCHEMA.md`](DATABASE_SCHEMA.md): estructura y esquema.
   El esquema versionado se ha desactualizado frente a producción más de una vez (regla 7 del `CLAUDE.md`).
4. [`CHANGELOG.md`](../CHANGELOG.md), sección `[Unreleased]`: qué está en código y qué falta aplicar.
5. [`docs/OPERACION.md`](OPERACION.md): cómo publicar, aplicar una migración, importar un workflow y regresar. Ejemplos completos:
   [`123_RUNBOOK.md`](../database/migrations/123_RUNBOOK.md) (base y frontend) y
   [`HERD_COUNT_RUNBOOK.md`](../../../../workflows/09-MCP-Agent-Cattle/v6/HERD_COUNT_RUNBOOK.md) (n8n).
6. [`workflows/09-MCP-Agent-Cattle/v6/README.md`](../../../../workflows/09-MCP-Agent-Cattle/v6/README.md) y
   [`workflows/06-dynamic-crud-engine/v6/README.md`](../../../../workflows/06-dynamic-crud-engine/v6/README.md): agentes y gateway.
7. Por tema, cuando haga falta: `docs/FECHAS_Y_ZONA_HORARIA.md`, `docs/FACTURAS_CFDI.md`, `docs/PALM_2B_STAGE2_DESIGN.md`, `docs/REPRO_PRODUCTION_RUNBOOK.md`,
   `docs/rfid-feasibility.md`.
8. Del repositorio raíz: `CONTRIBUTING.md` (commits, secretos) y las secciones "Despliegue" (incluye el runbook de
   workflows en n8n 2.x) y "Deuda técnica" del `CLAUDE.md` raíz.

## 3. Accesos que hay que entregar

Solo nombres genéricos. Marca cada uno cuando el nuevo responsable confirme que entra. Al terminar el traspaso, el dueño
revisa quién conserva acceso y rota lo que se haya compartido.

| Acceso | Para qué | Nivel sugerido |
|---|---|---|
| GitHub: colaborador del repositorio | ramas, PRs, revisar CI | escritura; sin permiso para saltarse las reglas de rama |
| Cuentas en las empresas de pruebas | probar pantallas y agentes en producción sin tocar datos de clientes (ganadería y palma: `CLAUDE.md`, reglas 11 y 18) | ADMIN y EDITOR sintéticas |
| Número de WhatsApp de pruebas | probar el agente por el canal real (nunca desde el editor de n8n) | registrado solo en la empresa de pruebas |
| Editor de n8n | importar workflows de los agentes y del gateway con su runbook | por acuerdo; normalmente publica el dueño |
| Panel de hosting (Plesk) del sitio de Agro ERP | revisar la acción de despliegue | lectura; despliega el dueño |
| SSH al servidor y base de datos | aplicar migraciones con su runbook | **se queda con el dueño**; la base tiene datos personales (CURP, RFC, padrón) |
| Copia local de la base | validar esquema antes de proponer cambios | **no se entrega**: es una restauración de producción con datos personales |
| Claves de OpenAI y de WhatsApp | viven en credenciales de n8n | no se entregan |

Sin acceso a la base, el nuevo responsable escribe la migración, sus pruebas en una base desechable y el runbook, y el
dueño la aplica.

## 4. Cómo se trabaja

- Todo cambio va en una **rama nueva** desde `develop` con PR a `develop` (squash merge). Nunca se escribe directo en
  `develop` ni en `main` (las reglas de rama lo impiden). Antes de empezar, revisar que `develop` no esté atrás de `main`.
- Commits en inglés con Conventional Commits y alcance: `feat(agro-erp): ...`, `fix(agro-erp): ...`,
  `security(agro-erp): ...`. Documentación y textos de pantalla en español de México.
- **CI corre** el build, las pruebas y el lint de `agro-erp` (`.github/workflows/ci.yml`, job "Workspace build"). Corre
  lo mismo en tu equipo antes de abrir el PR (sección 6).
- **Orden de despliegue de un cambio con base o n8n:** 1) base de datos, 2) n8n, 3) frontend. El PR no llega a `main`
  hasta completar 1 y 2 con su runbook (recuadro ⛔ obligatorio, ver `CLAUDE.md` raíz, "Despliegue").
- **Liberar** (`develop` → `main`) **es publicar:** desde el 2026-12-23 una tarea del servidor revisa `main` cada 5 minutos y
  publica Agro ERP, Hotel ERP y `hotel-website` si cambiaron sus archivos (`docs/ops/panel_autodeploy/README.md`, con el
  registro y cómo pausarla). Antes de liberar, revisar qué más lleva `develop`; después, comprobar que cambió el
  `main-*.js` publicado. El modo automático del panel, que falló el 2026-12-18, ya no se usa.
- **Workflows en n8n 2.x:** nunca `n8n import:workflow`. Se respalda producción, se compara por huella contra `main`
  (producción puede traer cambios manuales), se importa desde el editor, se publica y se vuelve a comparar.
- Probar los agentes **por el canal real** (Chat Web o WhatsApp) con la empresa de pruebas.

## 5. Reglas que no se rompen (resumen; el detalle está en `CLAUDE.md`)

- Nada de secretos, datos de clientes, aretes reales, CURP, RFC ni datos del servidor en el repo, en capturas ni en el build.
- Toda consulta y toda escritura filtra por `id_company`. Si el tenant es ambiguo, se detiene y se pregunta.
  `n8n_user` es superusuario: el aislamiento lo hacen el gateway y los `sp_*`, no RLS.
- Mutaciones por el gateway Meta-CRUD o por `sp_*`, nunca SQL suelto. Ventas y bajas solo por sus procedimientos
  (`sp_procesar_salida_ganado`, autorización asíncrona). `historico_movimientos` y las bitácoras son append-only.
- Toda respuesta del gateway revisa `error: true` y se muestra al usuario. Nunca `alert()`/`confirm()` (lo bloquea el lint).
- En los agentes, el tenant y el correo salen de la sesión verificada, nunca de lo que diga el modelo. Las escrituras
  del agente son de dos pasos (vista previa y confirmación). Con un IF o Switch delante de un AI Agent, `.first()`, no `.item`.
- Cada migración: dry run por defecto, una transacción, guardas de deriva, rollback sin `DROP` de datos, `state_check`,
  pruebas en base desechable y runbook. Se aplica primero en LOCAL y luego en producción en la misma sesión (lo hace el dueño).
- Pruebas con escritura en producción solo en las empresas de pruebas, nunca en una de cliente. Un n8n local importado
  desde producción apunta al MCP y al correo de producción: revisar la URL del nodo MCP y desactivar el correo antes de probar.
- Las pruebas no se desactivan ni se saltan para que pase un PR.

## 6. Primer día, sin tocar producción

`src/environments/environment.ts` no está en git. Para compilar y probar sin ningún backend, crea uno de marcador como
el de CI. Desde `hosting3m-workspace/`:

```sh
npm ci
mkdir -p projects/agro-erp/src/environments
cat > projects/agro-erp/src/environments/environment.ts <<'EOF'
export const environment = {
  production: false,
  apiUrl: 'https://example.invalid',
  apiUrl_crud: 'https://example.invalid',
  apiUrl_token: 'https://example.invalid',
  apiUrl_ai: 'https://example.invalid',
  apiUrl_upload: 'https://example.invalid'
};
EOF
npx ng build agro-erp
npm test -- agro-erp --watch=false
npm run lint:agro
```

Con ese archivo la app compila y las pruebas corren, pero no inicia sesión. Para ver pantallas con datos hace falta un
`environment.ts` que apunte a un n8n; nunca uses `ng serve` contra producción salvo que sepas que vas a escribir en
datos reales, y en ese caso solo con la empresa de pruebas.

Si todo pasa, abre un PR pequeño de prueba (por ejemplo, una corrección de texto) para recorrer el ciclo completo con el dueño.

## 7. Estado y pendientes (2026-12-29)

- **Uso sin señal (migraciones 129 y 130): encendido solo en las empresas de pruebas 3 y 10.** La 129 (chat) está en producción completa. La 130 (conteos y gastos
  de palma) tiene la base y el gateway en producción desde el 2026-12-29; el dueño probó la captura y el envío en un teléfono real el 2027-01-02 (un conteo y un gasto, confirmados en la base)
  ([`130_RUNBOOK.md`](../database/migrations/130_RUNBOOK.md), parte 3).
- **Migración 131 (pesajes, sanidad, partos y gastos de ganado sin señal): en producción desde el 2027-01-02, solo en la empresa 3.** El dueño la probó en un teléfono ese día
  ([`131_RUNBOOK.md`](../database/migrations/131_RUNBOOK.md)). También cambia el peso actual: un pesaje de un día anterior ya no reemplaza a uno más reciente.
- **Migración 132 (WhatsApp sin mensajes repetidos): en producción desde el 2027-01-02, base y n8n.** Falta probar en un teléfono qué hora manda Meta para un mensaje escrito sin señal un día antes ([`132_RUNBOOK.md`](../database/migrations/132_RUNBOOK.md)).

- **Migraciones 102 a 120 (sin 113): todas aplicadas en la base de producción**, comprobado por el dueño el 2026-12-19
  con [`migration_status_check.sql`](../database/migrations/migration_status_check.sql) (solo lectura; agrégale una fila por cada migración nueva). La consulta no revisa n8n.
- **Workflows en n8n:** `v6/MCP Server Cattle`, `v6/ai/chat cattle` (incluye la 120) y `v6/WhatsApp Agent Catlte` se compararon con el
  repositorio el 2026-12-24 y el 25. El 2026-12-25 también `v6/palm sale from xml` (117) y el gateway compartido `v6/CRUD` (103, 107, 128 y el bloqueo de estatus):
  no falta importar nada. Cómo compararlos y qué diferencias son normales: [`OPERACION.md`](OPERACION.md), sección 4.
- **Migración 122** (rotación de la llave de CURP y RFC): aplicada en producción el 2026-12-24 (`122_RUNBOOK.md`).
- **Fechas después de las 18:00:** los formularios de gastos, alta, sanidad y pesaje ya proponen el día de Ciudad de México, en
  producción desde el 2026-12-24 (#1515 y #1537). La vigencia de 60 días de TB y brucelosis en
  ventas también usa ese día: migración 123, aplicada en producción el 2026-12-24 (`123_RUNBOOK.md`). Los 20 gastos
  anteriores con la fecha corrida se corrigieron con la migración 124, aplicada en producción el 2026-12-24 (`124_RUNBOOK.md`). Detalle: [`FECHAS_Y_ZONA_HORARIA.md`](FECHAS_Y_ZONA_HORARIA.md).
- **Migración 125, aplicada en producción el 2026-12-25:** vistas de cumplimiento, `vw_cattle_kpi` y fecha de las palpaciones con el día de Ciudad de México, junto con
  la lista de eventos sanitarios del formulario de gastos. Pasos: [`125_RUNBOOK.md`](../database/migrations/125_RUNBOOK.md).
- **Conteo del hato:** el agente y el tablero ya no cuentan animales muertos, y el agente cuenta por especie. En producción desde el
  2026-12-25 ([`HERD_COUNT_RUNBOOK.md`](../../../../workflows/09-MCP-Agent-Cattle/v6/HERD_COUNT_RUNBOOK.md)).
- **LOCAL:** copia de producción del 2026-12-25. Se renueva a mano: [`database/local_copy/`](../database/local_copy/README.md).
- **Migración 126, aplicada en producción el 2026-12-25:** edad de los animales, reportes de partos y confirmaciones del agente con el día de Ciudad de México. Base y
  n8n: [`126_RUNBOOK.md`](../database/migrations/126_RUNBOOK.md). Probada con el agente el 2026-12-25 después de las 18:00: partos y vacuna con el día correcto.
- **Pendientes sin empezar, en orden sugerido:**
  1. **Que el lápiz pida autorización para cambiar arete, fuego y chip** (decisión del dueño, 2026-12-29; sin fecha). Hoy los cambia directo ([reglas de negocio](REGLAS-DE-NEGOCIO.md), secciones 6 y 12).
  2. **Revertir una venta registrada por error** (trabajo futuro): hoy no hay pantalla ni procedimiento para hacerlo, y el lápiz ya no regresa
     al hato un animal que salió. Requiere diseño y aprobación del dueño antes de escribir código.
  3. `view_employee_credentials` no permite altas ni ediciones; ninguna pantalla conocida la usa.
- **Manuales** ([ganadería](MANUAL_USUARIO.md) y [palma](MANUAL_USUARIO_PALMA.md)): antes de repartirlos, el dueño llena el número de WhatsApp y el contacto de soporte
  **en su copia**. En el repositorio se quedan los espacios en blanco, porque es público.
- **Corregido en producción el 2026-12-25** (base, n8n y release #1576) y probado en pantalla por el dueño en la empresa 3:
  - **Venta directa desde el censo:** solo `ADMIN`, en la pantalla y en el servidor ([`127_RUNBOOK.md`](../database/migrations/127_RUNBOOK.md)).
  - **"Parto Registrado" en Sanidad:** da de alta a la cría ligada a su madre ([`128_RUNBOOK.md`](../database/migrations/128_RUNBOOK.md)). No había partos
    anotados antes en Sanidad, así que no quedan crías por recuperar.
  - **Vender o dar por muerto un animal al editarlo:** bloqueado en la pantalla (#1578, release #1581) y en el servidor, para cualquier rol
    ([`HERD_STATUS_RUNBOOK.md`](../../../../workflows/06-dynamic-crud-engine/v6/HERD_STATUS_RUNBOOK.md)). El lápiz tampoco regresa al hato un animal que
    ya salió (ver "Revertir una venta" en los pendientes).
- Mejoras fase 1 (avisos en pantalla, paginación del gateway, ESLint, Tabler sin CDN): **en producción** desde el 2026-12-18.
- Mejoras fase 2 (unificar los prompts de los dos agentes): propuesta, espera los exports de producción de los workflows.
- Captura sin conexión: en pruebas, ver arriba. En ganadería no hay cola. Lector RFID: falta la prueba física ([`rfid-feasibility.md`](rfid-feasibility.md), sección 6). Ninguno de los dos se promete al cliente.
- Seguimientos: Tabler `1.8.2` con revisión visual; 172 avisos de `no-explicit-any`; las tools MCP de ganadería siguen
  con el tenant controlado por el prompt (regla 6), a diferencia de las de palma.
- Dato pendiente del panel: la acción exacta de despliegue (rama, modo, comando y de dónde sale `environment.ts`).
- Lista completa de deuda: sección "Deuda técnica activa" del `CLAUDE.md` del proyecto y "Riesgos abiertos" del README.

Actualiza esta guía si cambia el flujo o la lista de accesos.

## 8. Checklist de entrega

- [ ] El nuevo responsable leyó las secciones 2 y 5, el índice y las reglas de negocio.
- [ ] Accesos de la sección 3 entregados por gestor de contraseñas y probados.
- [ ] Corrió la sección 6 en su equipo (build, pruebas y lint en verde).
- [x] El dueño confirmó que las migraciones 102 a 120 están aplicadas en la base (2026-12-19).
- [x] Se confirmó por comparación que los workflows de esas migraciones están publicados en n8n (2026-12-25).
- [ ] Probó el Chat Web y WhatsApp con la empresa de pruebas.
- [ ] Hizo un PR de prueba y lo liberó acompañado del dueño.
- [ ] Sabe a quién avisar si algo falla en producción y cómo hacer rollback (sección "Rollback" de cada runbook).
- [ ] El dueño revisó qué accesos quedan activos y rotó los compartidos.
