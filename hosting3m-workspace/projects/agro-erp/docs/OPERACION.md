# Guía de operación de Agro ERP

Qué hacer, paso a paso, para publicar, cambiar la base o los agentes, comprobar y regresar. Las reglas y su porqué están en
[`CLAUDE.md`](../CLAUDE.md), [`REGLAS-DE-NEGOCIO.md`](REGLAS-DE-NEGOCIO.md) y [`HANDOFF.md`](HANDOFF.md); todos los documentos, en el [índice](README.md). Cada migración o workflow tiene además su runbook, **que manda sobre esta guía**.

| Necesito… | Sección |
|---|---|
| Publicar un cambio de pantalla | [2](#2-publicar-un-cambio) |
| Aplicar una migración | [3](#3-aplicar-una-migración) |
| Importar o comparar un workflow de n8n | [4](#4-importar-un-workflow-de-n8n) |
| Comprobar que todo quedó bien | [5](#5-comprobar-en-producción) |
| Regresar a la versión anterior | [6](#6-regresar) |
| Algo falla y no sé por dónde empezar | [7](#7-cuando-algo-falla) |
| Respaldos y claves | [8](#8-respaldos-y-claves) |

## 1. Antes de empezar

- **Quién:** la base, n8n y los merges los corre el dueño. Quien prepara el cambio entrega el PR y el runbook.
- **Dónde se corre cada comando:**
  - **[repo]** = terminal de tu equipo, en la raíz del clon.
  - **[migraciones]** = tu equipo, en `hosting3m-workspace/projects/agro-erp/database/migrations`.
  - **[cualquiera]** = tu equipo, en cualquier carpeta.
- `ssh vps` es el alias del servidor en la configuración de SSH de tu equipo.
- **Orden fijo:** base de datos, luego n8n, al final el frontend. Un merge a `main` publica solo, así que los dos primeros van antes.
- **Un paso a la vez.** Si la salida no es la esperada, detente ahí; no sigas "a ver si con el siguiente se arregla".
- **Pruebas:** solo en la empresa 3 (ganadería) o en la de pruebas de palma ([`CLAUDE.md`](../CLAUDE.md), reglas 11 y 18). Nunca en una de cliente.

## 2. Publicar un cambio

1. **[cualquiera]** Integra el PR a `develop` cuando sus checks estén en verde. Cambia `N` por su número:
   ```sh
   gh pr checks N --watch --repo fjpimienta/n8n-enterprise-automation-suite
   gh pr merge N --squash --repo fjpimienta/n8n-enterprise-automation-suite
   ```
2. **[repo]** Mira qué más se va a publicar. `main` publica también Hotel ERP y los sitios:
   ```sh
   git fetch origin && git diff --stat origin/main origin/develop
   ```
   Si aparece algo que depende de la base o de n8n y su runbook no está completo, **detente**.
3. **[cualquiera]** Si `develop` está atrás de `main` (pasa después de cada release), sincroniza primero. Este merge lleva `--merge`, no `--squash`:
   ```sh
   gh pr create --base develop --head main --title "chore: sync main into develop" --body "Sync after the last release." --repo fjpimienta/n8n-enterprise-automation-suite
   gh pr merge N --merge --repo fjpimienta/n8n-enterprise-automation-suite
   ```
4. **[cualquiera]** Anota la versión publicada hoy:
   ```sh
   curl -s "https://agroerp.hosting3m.com/?v=$(date +%s)" | grep -oE 'main-[A-Za-z0-9_-]+\.js' | sort -u
   ```
5. **[cualquiera]** Abre el release y, con los checks en verde, intégralo. **Este paso publica en producción:**
   ```sh
   gh pr create --base main --head develop --title "release(agro-erp): <qué cambia>" --body "<resumen>" --repo fjpimienta/n8n-enterprise-automation-suite
   gh pr merge N --merge --repo fjpimienta/n8n-enterprise-automation-suite
   ```
6. Espera unos 10 minutos: el servidor revisa `main` cada 5 y luego compila. Repite el paso 4; el nombre debe ser otro. Solo cambia si
   el release trae código de la app: con documentación o SQL queda igual.

Si `gh pr merge` dice "base branch policy prohibits the merge", falta un check: espera y repite. No uses `--admin`, porque se salta la protección.

## 3. Aplicar una migración

Usa los comandos del `NNN_RUNBOOK.md` de esa migración. Todas siguen esta secuencia:

| Paso | Qué hace | Señal para seguir |
|---|---|---|
| 1. Estado antes | `NNN_state_check.sql` con `expect=before`; solo lee | `STATE OK: before` |
| 2. Respaldo | `pg_dump` en el servidor, con permisos solo para tu usuario | Archivo mayor que 0 |
| 3. Prueba del respaldo | `pg_restore --list` | Un número mayor que 0 |
| 4. Dry run | Hace el cambio y lo revierte | `*** DRY RUN: NNN rolled back ***` |
| 5. Aplicar | El mismo archivo con `-v apply=true` | `*** NNN COMMITTED ***` |
| 6. Estado después | `state_check` con `expect=applied` | `STATE OK: applied` y las mismas huellas de datos |

- `ABORT` significa que no se cambió nada. Guarda el mensaje y revisa antes de repetir.
- **LOCAL es una copia con fecha** (la última, del 2026-12-25). Renuévala antes de ensayar si producción cambió:
  [`database/local_copy/`](../database/local_copy/README.md). El estado real siempre se comprueba con el paso 1 y el dry run en producción.
- `NNN_tests.sql` nunca se corre en producción.

**[migraciones]** Para saber qué migraciones están aplicadas, de la 102 en adelante (solo lectura):

```sh
ssh vps 'docker exec -i n8n-enterprise-db psql -X -v ON_ERROR_STOP=1 -U n8n_user -d hosting3m_db' < migration_status_check.sql
```

## 4. Importar un workflow de n8n

Nunca `n8n import:workflow`: desactiva el workflow. Se importa desde el editor, a partir del respaldo de producción, porque producción
conserva valores propios (credenciales, el subflujo de `Venta Palma XML` y ajustes) que el archivo del repositorio no tiene.

1. **En n8n:** abre el workflow y usa **⋯ → Download**.
2. **[repo]** Prepara las variables. Ajusta las tres primeras líneas; el ejemplo es el servidor de herramientas de ganadería:
   ```sh
   DESCARGA="$HOME/Descargas/v6_MCP Server Cattle.json"
   ARCHIVO=workflows/09-MCP-Agent-Cattle/v6/v6_MCP_Server_Cattle.json
   NODOS=(count_livestock)
   B=~/backups/n8n_$(date +%F); mkdir -p "$B"; chmod 700 "$B"
   cp "$DESCARGA" "$B/RESPALDO.json"; chmod 600 "$B/RESPALDO.json"
   git fetch origin
   git show origin/develop:workflows/06-dynamic-crud-engine/v5/workflow_import_tools.py > "$B/tools.py"
   git show origin/main:"$ARCHIVO" > "$B/main.json"; git show origin/develop:"$ARCHIVO" > "$B/develop.json"
   ```
3. **[repo]** Compara producción con `main`:
   ```sh
   python3 "$B/tools.py" compare "$B/RESPALDO.json" "$B/main.json"
   ```
   Esperado: `No differences.` En `v6/ai/chat cattle` es normal que difiera `Venta Palma XML`. **Cualquier otra diferencia es un cambio
   hecho a mano en producción: detente** y pásalo primero al repositorio. Si solo querías comparar, termina aquí.
4. **[repo]** Construye el archivo a importar:
   ```sh
   python3 "$B/tools.py" build "$B/RESPALDO.json" "$B/develop.json" "$B/NUEVO.json" --nodes "${NODOS[@]}"
   python3 "$B/tools.py" compare "$B/RESPALDO.json" "$B/NUEVO.json" --meta
   ```
   Solo deben diferir los nodos que pusiste en `NODOS`.
5. **En n8n:** haz clic en el lienzo, **Ctrl+A** y **Supr** hasta dejarlo vacío. Si no lo vacías, los nodos se duplican.
6. **⋯ → Import from file…** y elige `NUEVO.json` de la carpeta de hoy para ese workflow. No elijas el respaldo ni un archivo de otra importación, que se
   llaman igual: cópialo antes con un nombre propio (por ejemplo, `GATEWAY_128.json`). Si al publicar sale `Conflicting Trigger Path`, importaste el archivo
   de **otro** workflow: no desactives el que menciona el aviso; vacía el lienzo e importa el correcto.
7. Revisa que ningún nodo marque una credencial faltante. Pulsa **Save** y **Publish**, y confirma que aparece publicado.
8. Descárgalo otra vez, actualiza `DESCARGA` con el archivo nuevo y comprueba:
   ```sh
   python3 "$B/tools.py" compare "$DESCARGA" "$B/NUEVO.json" --meta
   ```
   Debe decir `No differences.` Si no, la importación no se guardó o se eligió otro archivo.
9. Prueba por el canal real (Chat Web y WhatsApp), no desde el editor.

**Varios workflows:** el orden lo da su runbook. Si cambia una herramienta y los prompts, normalmente va primero `v6/MCP Server Cattle`.

**Después de importar, lleva `develop` a `main`** aunque la pantalla no cambie. Si no, la siguiente comparación del paso 3 marcará una diferencia.

**Comparados con producción el 2026-12-25:** el gateway `v6/CRUD` (103, 107, 128 y el bloqueo de estatus; archivo `workflows/06-dynamic-crud-engine/v6/v6-crud.json`)
dio `No differences.` El 2026-12-29 se importó dos veces: con `sp_offline_capture`
([`130_RUNBOOK.md`](../database/migrations/130_RUNBOOK.md)) y con el mensaje de dato obligatorio
([`REQUIRED_FIELD_RUNBOOK.md`](../../../../workflows/06-dynamic-crud-engine/v6/REQUIRED_FIELD_RUNBOOK.md)). El gateway es compartido: solo se importa con un runbook propio. `v6/palm sale from xml` (117) tiene la misma lógica,
credenciales y conexiones; con `--meta` marca el nodo de entrada y los ajustes. Es normal si solo son estos valores:

| Dónde | Producción | Repositorio | Por qué no importa |
|---|---|---|---|
| Entrada, `inputSource` | no aparece | `workflowInputs` | Es el valor predeterminado del nodo; n8n lo omite al exportar |
| Ajustes, `saveExecutionProgress` | no aparece | `false` | El predeterminado de n8n es `false`, salvo que el servidor defina `EXECUTIONS_DATA_SAVE_ON_PROGRESS` |
| Ajustes, `binaryMode` | `separate` | no aparece | Dónde guarda n8n los archivos binarios; `v6/CRUD` tiene el mismo valor |
| Ajustes, `timeSavedPerExecution` | no aparece | `3` | Solo alimenta la estadística de tiempo ahorrado |

`saveDataSuccessExecution` y `saveDataErrorExecution` deben seguir en `none` (las facturas no se guardan en el historial). Si alguno difiere, detente.

## 5. Comprobar en producción

Con la empresa 3, y recargando con **Ctrl+Shift+R** (la app instalada puede mostrar la versión anterior en la primera carga):

| Qué | Cómo | Esperado |
|---|---|---|
| Conteo | Chat Web y WhatsApp: "¿Cuántas vacas hay?" y "¿Cuántas vacas activas tengo?" | El mismo número en las dos preguntas y en los dos canales |
| Especie | "¿Cuántos borregos hay?" | Machos y hembras de esa especie, no todo el hato |
| Tablero | Filtro "Solo bajas y ventas" | Los animales muertos aparecen ahí y no en "Activos" |
| Gasto | "Compré 5 kilos de sal por 100 pesos", y luego "No" | Resumen con la fecha de hoy y un solo Sí/No; no guarda nada |
| Sin señal (empresas 3 y 10) | Las pruebas en teléfono de [`130_RUNBOOK.md`](../database/migrations/130_RUNBOOK.md), parte 3 | Los registros quedan en "Pendientes" y se guardan una sola vez al enviarlos |
| Fecha | **Después de las 18:00:** abre **Pesar** y **Sanidad**, y cierra sin guardar | La fecha de hoy, no la de mañana |

## 6. Regresar

| Qué se cambió | Cómo se regresa |
|---|---|
| Pantalla | Revierte el PR con otro PR a `develop` y haz un release (sección 2) |
| Pantalla, y urge | Restaura el respaldo del sitio: [`ROLLBACK.md`](../../../../docs/ops/panel_autodeploy/ROLLBACK.md). Revierte también en `main`, o se vuelve a publicar |
| Uso sin señal, sin quitar lo demás | Vacía la lista del interruptor (abajo) y haz un release |
| Workflow | Vacía el lienzo, importa `RESPALDO.json`, **Save** y **Publish** |
| Base | `NNN_rollback.sql` del runbook: primero dry run y después `-v apply=true` |

**Interruptores del uso sin señal** (listas de empresas en `src/app/`; vacía = apagado):

| Qué apaga | Constante | Archivo |
|---|---|---|
| Las 16 horas extra con PIN y la copia de palma | `OFFLINE_GRACE_ENABLED_COMPANIES` | `core/config/offline-grace.config.ts` |
| Mensajes del chat sin señal | `OFFLINE_CHAT_ENABLED_COMPANIES` | `features/offline-chat/offline-chat.config.ts` |
| Conteos y gastos de palma sin señal (y también los de ganado) | `OFFLINE_CAPTURE_ENABLED_COMPANIES` | `features/offline-capture/offline-capture.config.ts` |
| Solo los formularios de ganado sin señal (131, sin publicar) | `OFFLINE_LIVESTOCK_CAPTURE_ENABLED_COMPANIES` | `features/offline-capture/offline-capture.config.ts` |

Antes de apagar uno, pide a los usuarios que envíen sus pendientes: se conservan en el teléfono, pero no se pueden enviar hasta volver a encenderlo.

Si el cambio tocó varias capas, regresa al revés: pantalla, n8n y al final la base. Restaurar un `pg_dump` completo es el último recurso:
**se pierde todo lo capturado después de ese respaldo** y se deshacen las migraciones posteriores.

## 7. Cuando algo falla

| Síntoma | Revisa primero |
|---|---|
| El sitio sigue en la versión anterior después de 15 minutos | El registro de la publicación en el servidor y si quedó marcada como fallida: [`panel_autodeploy`](../../../../docs/ops/panel_autodeploy/README.md), "Read the log and retry" |
| Un usuario ve la versión anterior | Que cierre todas las pestañas de la app, abra de nuevo y recargue |
| Un agente no contesta | En n8n, que el workflow esté publicado, y su última ejecución. Para ganadería, revisa también `v6/MCP Server Cattle` |
| Chat Web contesta "Ocurrió un error inesperado" y en n8n dice `no credits remaining` | Se acabó el saldo de OpenAI (pasó el 2026-12-25). Recárgalo en la facturación de OpenAI. Antes de repetir un registro, revisa en la bitácora que no se haya guardado |
| Solo falla WhatsApp | Que `v6/WhatsApp Agent Catlte` esté publicado y sus últimas ejecuciones. Si no hay ejecuciones nuevas, sigue "WhatsApp no recibe mensajes", abajo |
| Llega una alerta de error | Trae el workflow, el nodo y el enlace a la ejecución. Ábrela en n8n para ver la causa |
| El agente y el tablero dan totales distintos | Que ambos excluyan los mismos estatus: [`HERD_COUNT_RUNBOOK.md`](../../../../workflows/09-MCP-Agent-Cattle/v6/HERD_COUNT_RUNBOOK.md) |
| Un registro quedó con la fecha de mañana | [`FECHAS_Y_ZONA_HORARIA.md`](FECHAS_Y_ZONA_HORARIA.md), parte operativa |
| Un registro sin señal no aparece en la lista | Que el usuario abra "Pendientes" con la misma cuenta y empresa y lo envíe. Nada se envía solo |
| "Pendientes" rechaza un registro | El motivo está en la misma lista: corrígelo ahí y envíalo otra vez |
| Se olvidó el PIN | Iniciar sesión con señal. A los 5 intentos fallidos el PIN se borra; los pendientes se conservan |
| No se ven CURP o RFC | No repitas la rotación. Corre `122_state_check.sql` con `expect=applied` ([`122_RUNBOOK.md`](../database/migrations/122_RUNBOOK.md)) |
| Un usuario ve datos de otra empresa | **Es un incidente de seguridad.** Anota usuario, empresa, pantalla y hora, y avisa al dueño de inmediato |

Para pedir ayuda, manda: empresa (número, no nombre), usuario (rol, no correo), pantalla o mensaje exacto, y hora. Sin aretes, CURP, RFC ni capturas con
datos de clientes.

### WhatsApp no recibe mensajes

1. En n8n, abre las ejecuciones de `v6/WhatsApp Agent Catlte`. Si aparecen al mandar un mensaje, el problema está dentro del workflow: abre la que falló.
2. Si no aparece ninguna, revisa que el workflow **no tenga cambios guardados sin publicar**. Si los tiene, detente: el paso siguiente los publicaría.
3. Despublica el workflow, espera unos segundos y pulsa **Publish**. Eso vuelve a registrar la suscripción con Meta.
4. Manda un mensaje desde un número de pruebas y confirma que aparece la ejecución.
5. Si n8n dice que la aplicación ya tiene una suscripción, otra instancia la tomó (por ejemplo, un n8n local). Apaga ahí el agente de WhatsApp y repite el paso 3.

No publiques `v6/infra-whatsapp-trigger-resync` para resolverlo:
[por qué](../../../../workflows/09-MCP-Agent-Cattle/v6/README.md#por-qué-no-se-publica-el-reinicio-automático).

## 8. Respaldos y claves

- **Respaldo diario:** corre en el servidor a las 03:30 (hora del servidor), cifrado, y guarda 7 días. Qué incluye:
  [`daily_backup`](../../../../docs/ops/daily_backup/README.md). Cómo probar que se puede restaurar:
  [`BACKUP_RESTORE_TEST.md`](../../../../docs/ops/BACKUP_RESTORE_TEST.md).
- **Respaldos hechos a mano** (`pre_NNN.dump` y los de n8n): traen datos personales. Guárdalos con permisos `600`, fuera del repositorio.
- **Clave de CURP, RFC y NSS:** vive dentro de la base y nadie la conoce. Va incluida en los respaldos de la base, así que no hay que guardarla aparte.
  Los respaldos **anteriores a la migración 122** se abren con la clave que estuvo publicada: restringe su acceso.
- **`JWT_SECRET` e `INTERNAL_SECRET`:** se rotan juntos y en todos los servicios que los usan. Pasos y precauciones en el
  [`CLAUDE.md` raíz](../../../../CLAUDE.md), "Rotación de secretos". Al rotarlos se cierran todas las sesiones.
- Nunca pegues un secreto en un chat, un PR o una captura. Si pasó, dalo por comprometido y rótalo.
