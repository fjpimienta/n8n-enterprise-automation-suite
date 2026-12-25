> ⛔ **NO MERGEAR A `main` HASTA COMPLETAR LAS PARTES 1 Y 2** (base de datos y n8n, verificadas con sus huellas).
> Un merge a `main` puede llegar a producción sin más confirmación. **Tampoco integres este PR a `develop` hasta que la pantalla (#1578) esté
> publicada:** este cambio va después de ella, no antes.

> **Estado: Partes 0, 1 y 2 COMPLETAS en producción (2026-12-25).** La Parte 3 se cumple con el release que lleva este registro a `main`. Resultados en
> "Pruebas hechas".

# Runbook: el gateway no acepta ventas ni muertes como edición del animal

## Qué cambia

Solo `v6/CRUD` (`v6-crud.json`), y solo para `insert` y `update` directos de `cattle_livestock`:

| Nodo | Cambio |
|---|---|
| `Security Validation` | Si el estatus nuevo es `VENDIDO`, `BAJA_MORTANDAD`, `FINALIZADO`, `BAJA_DEPURACION_DATOS`, `MUERTO` o `BAJA`, contesta `error: true` con un mensaje claro y no guarda nada |
| `Build Query` | Si se manda un estatus, el animal que ya salió del hato no se modifica: un vendido no regresa a `ACTIVO` |

⚠️ **`v6/CRUD` es el gateway compartido:** lo usa todo Agro ERP. Las demás tablas y operaciones generan el mismo SQL que antes. El hotel usa `v5/CRUD`.

**No cambia:** la venta directa del `ADMIN` (`salida_ganado`), las autorizaciones ni los agentes. Usan procedimientos (`sp_*`), no este camino.

**Por qué va después de la pantalla:** el lápiz anterior a #1578 reenvía siempre el estatus. Con el gateway primero, corregir cualquier dato de un
animal vendido daría error. Un navegador con la versión anterior guardada verá ese error hasta recargar la página.

## Parte 0: la pantalla primero

1. Publica #1578 ([`OPERACION.md`](../../../hosting3m-workspace/projects/agro-erp/docs/OPERACION.md), sección 2) y confirma que cambió el nombre de `main-*.js`.
2. En la empresa 3, abre el lápiz de un animal vivo: el estatus ya no ofrece Vendido, Muerto ni Baja.
3. Integra este PR a `develop`.

## Parte 1: base de datos

Nada que aplicar.

## Parte 2: n8n (solo el dueño, desde el editor; nunca `n8n import:workflow`)

`OPERACION.md`, sección 4, dice que el gateway solo se importa con un runbook propio: es este. Sigue sus pasos con `v6/CRUD`, fuera de las horas
de captura y con estas variables:

```sh
DESCARGA="$HOME/Descargas/v6_CRUD.json"     # ajusta al nombre del archivo descargado
ARCHIVO=workflows/06-dynamic-crud-engine/v6/v6-crud.json
NODOS=("Security Validation" "Build Query")
```

- Producción contra `main` debe decir `No differences.` Si no, **detente**: hay un cambio hecho a mano.
- El respaldo contra `NUEVO.json` debe marcar **solo** `Build Query` y `Security Validation`.
- Después de publicar, la descarga nueva contra `NUEVO.json` debe decir `No differences.`

Comprueba enseguida, **solo en la empresa de pruebas (3)**:

| Acción | Esperado |
|---|---|
| Abrir Censo Biológico | La lista carga |
| Registrar un pesaje a un animal de prueba | Se guarda |
| Lápiz de un animal vivo: cambiar el peso | Se guarda y conserva su estatus |
| Lápiz de una vaca preñada de prueba: pasar a Activo | Se guarda |
| Lápiz de un animal vendido de prueba: cambiar el número a fuego | Se guarda y sigue como vendido |

La pantalla ya no puede mandar los estatus bloqueados, así que el rechazo no se ve desde ahí. Lo comprueban las pruebas automáticas y la
comparación del workflow publicado.

## Parte 3: llevar `develop` a `main` (solo si las Partes 1 y 2 están OK)

No cambia la pantalla, pero hace falta para que la siguiente comparación contra `main` no marque diferencia.

## Rollback

En n8n vacía el lienzo, importa el respaldo de la Parte 2, **Save** y **Publish**. Descárgalo otra vez y compáralo con el respaldo: debe decir
`No differences.` La pantalla no se revierte. No hay datos que corregir.

## Pruebas hechas

`test_v6_herd_status.mjs` ejecuta el código real de los dos nodos y su SQL en un Postgres desechable (PGlite), con datos ficticios.

**Resultados del 2026-12-25:**

| Paso | Resultado |
|---|---|
| Pantalla (#1578, release #1581) | Publicada; cambió el nombre de `main-*.js` |
| `v6/CRUD` contra `main`, antes de importar | `No differences.` |
| Respaldo contra el archivo a importar, con `--meta` | Solo `Build Query` y `Security Validation` |
| `v6/CRUD` descargado después de importar, con `--meta` | `No differences.` |
| Pruebas en pantalla de la Parte 2, empresa 3 | Aprobadas por el dueño |

El rechazo del servidor no se probó con una petición directa a producción: lo cubren las pruebas automáticas y la comparación.
