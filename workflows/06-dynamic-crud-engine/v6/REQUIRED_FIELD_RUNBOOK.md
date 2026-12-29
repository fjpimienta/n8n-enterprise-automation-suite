> ⛔ **NO MERGEAR A `main` HASTA COMPLETAR LAS PARTES 1 Y 2** (base de datos y n8n, verificadas con sus huellas).
> Un merge a `main` puede llegar a producción sin más confirmación: si el frontend se despliega antes, la pantalla nueva falla en producción.

> **Estado: pendiente de importar en producción.** Este PR sí se puede integrar a `develop`: no cambia ninguna pantalla.

# Runbook: mensaje claro cuando falta un dato obligatorio (#1054)

## Qué cambia

Solo `v6/CRUD` (`v6-crud.json`), el gateway de Agro ERP y de Personal en Hotel ERP:

| Nodo | Cambio |
|---|---|
| `Normalize Data` | Si la base rechaza un `insert` o `update` porque falta una columna obligatoria, contesta `Falta un dato obligatorio: <campo>.` con código `REQUIRED_FIELD`, en lugar del texto crudo de Postgres |
| `Schema Validate` | Se quita una revisión que nunca funcionó. El resultado del nodo es el mismo |

**No cambia:** qué se guarda y qué se rechaza. Los permisos, la empresa, los procedimientos (`sp_*`) y los demás errores siguen igual.

**Por qué no se activó la revisión:** en producción (leído el 2026-12-29), `crud_models` marca como obligatorios datos que pueden ir vacíos. Un
activo del hotel en bodega no tiene habitación, por ejemplo. Exigirlos impediría guardar registros válidos.

## Parte 1: base de datos

Nada que aplicar.

## Parte 2: n8n (solo el dueño, desde el editor; nunca `n8n import:workflow`)

Con este PR ya en `develop`, sigue la sección 4 de [`OPERACION.md`](../../../hosting3m-workspace/projects/agro-erp/docs/OPERACION.md) con
`v6/CRUD`, fuera de las horas de captura y con estas variables:

```sh
DESCARGA="$HOME/Descargas/v6_CRUD.json"     # ajusta al nombre del archivo descargado
ARCHIVO=workflows/06-dynamic-crud-engine/v6/v6-crud.json
NODOS=("Schema Validate" "Normalize Data")
```

- Producción contra `main` debe decir `No differences.` Si no, **detente**: hay un cambio hecho a mano.
- El respaldo contra `NUEVO.json` debe marcar **solo** `Normalize Data` y `Schema Validate`.
- Después de publicar, la descarga nueva contra `NUEVO.json` debe decir `No differences.`

Comprueba enseguida, **solo en la empresa de pruebas (3)**:

| Acción | Esperado |
|---|---|
| Abrir Censo Biológico | La lista carga |
| Registrar un pesaje a un animal de prueba | Se guarda |
| Lápiz de un animal vivo: cambiar el peso | Se guarda |

Las pantallas ya piden los datos obligatorios, así que el mensaje nuevo casi nunca se verá desde ahí. Lo comprueban las pruebas automáticas.

## Parte 3: llevar `develop` a `main` (solo si las Partes 1 y 2 están OK)

No cambia la pantalla, pero hace falta para que la siguiente comparación contra `main` no marque diferencia.

## Rollback

En n8n vacía el lienzo, importa el respaldo de la Parte 2, **Save** y **Publish**. Descárgalo otra vez y compáralo con el respaldo: debe decir
`No differences.` No hay datos que corregir.

## Pruebas hechas

`tests/test_v6_required_field.mjs` ejecuta el código real de los dos nodos y comprueba el texto del error con un Postgres desechable (PGlite).
La importación en n8n está pendiente.
