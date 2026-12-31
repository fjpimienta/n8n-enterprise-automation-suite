> ⛔ **NO MERGEAR A `main` HASTA COMPLETAR LAS PARTES 1 Y 2** (base de datos y n8n, verificadas con sus huellas).
> Un merge a `main` puede llegar a producción sin más confirmación: si el frontend se despliega antes, la pantalla nueva falla en producción.

> **Estado: preparado, sin importar.** Ninguna pantalla cambia con este PR: la lista de modelos movidos a `v6` está vacía.

# Runbook: `v6/CRUD` atiende los modelos del hotel (etapa 2 de la migración)

## Qué cambia

Solo tres nodos de `v6/CRUD` (`v6-crud.json`), y solo para las 17 tablas del hotel que `v5` ya separa por empresa. Agro ERP y Personal quedan igual.

| Nodo | Cambio |
|---|---|
| `Build Query` | Las tablas del hotel se filtran siempre por `id_company`, diga lo que diga `crud_models`. Cada escritura lleva a la base la persona del token (`hotel_set_actor`, H013), como en `v5` |
| `Security Validation` | Quien no puede editar gastos tampoco puede sobrescribir uno con un `insert`. Una tabla del hotel sin empresa (`hotel_reviews`) no se atiende |
| `Normalize Data` | Los mismos códigos y mensajes de `v5` (`PERIOD_CLOSED`, `SHIFT_CHANGED`, etc.), sin texto de la base |

**No cambia ningún dato** ni la estructura de la base. `v5/CRUD` no se toca y sigue atendiendo todas las pantallas del hotel, salvo Personal.

**Diferencias a propósito con `v5`:** un dato obligatorio faltante dice cuál es (`REQUIRED_FIELD`), y un `insert` que no guardó nada responde error en vez de éxito.

## Cuándo

Después de capturar los saldos iniciales del 2027-01-01 en Conciliación, y fuera de las horas de captura de Agro ERP, porque el gateway es compartido.

## Parte 1: base de datos (solo lectura)

No hay nada que aplicar. Esta consulta comprueba la configuración real, que no está en el repositorio:

```sql
SELECT model_name, table_name, primary_key, allowed_ops, allowed_roles_select, allowed_roles_insert, allowed_roles_update, allowed_roles_delete
  FROM crud_models WHERE table_name ~ '^(vw_)?hotel_' ORDER BY model_name;
```

Esperado: 18 modelos (los de `contrato-backend.md`, sección 2, sin `users`). **Detente** si aparece una tabla que no está en `HOTEL_TABLES` de `Build Query`, salvo
`hotel_reviews`, o si `primary_key` no es `id` (`hotel_cash_tracking` usa la suya, solo lectura).

## Parte 2: n8n (solo el dueño, desde el editor; nunca `n8n import:workflow`)

Con este PR ya en `develop`, sigue la sección 4 de [`OPERACION.md`](../../../hosting3m-workspace/projects/agro-erp/docs/OPERACION.md) con estas variables:

```sh
DESCARGA="$HOME/Descargas/v6_CRUD.json"     # ajusta al nombre del archivo descargado
ARCHIVO=workflows/06-dynamic-crud-engine/v6/v6-crud.json
NODOS=("Build Query" "Security Validation" "Normalize Data")
```

- Producción contra `main` debe decir `No differences.` Si no, **detente**: hay un cambio hecho a mano.
- El respaldo contra `NUEVO.json` debe marcar **solo** esos tres nodos.
- Después de publicar, la descarga nueva contra `NUEVO.json` debe decir `No differences.`

### Comprobación sin escribir nada

1. **Agro ERP:** abre Censo Biológico. **Hotel ERP:** abre Personal. Las dos listas cargan.
2. **Hotel ERP**, con la cuenta ADMIN y en el Panel: abre la consola del navegador (F12) y pega esto. Solo lee; compara `v5` con `v6` modelo por modelo.

```js
(async () => {
  const v5 = performance.getEntriesByType('resource').map(e => e.name).find(u => u.includes('/crud/v5/')).replace(/\/crud\/v5\/.*/, '/crud/v5');
  const v6 = v5.replace(/\/webhook\/.*/, '/webhook/586606bc-e1df-4c02-bf37-10e0a87d4bfd/crud/v6');
  const token = localStorage.getItem('authToken');
  const company = JSON.parse(atob(token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))).id_company;
  const read = async (base, model, sort_by) => {
    const r = await fetch(`${base}/${model}`, { method: 'POST', body: JSON.stringify({ operation: 'getall', limit: 2000, sort_by }),
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}`, 'x-tenant-id': String(company) } });
    const text = await r.text(); let data; try { data = JSON.parse(text).data; } catch { /* empty body */ }
    return { status: r.status, rows: Array.isArray(data) ? data.length : 'sin lista', data: JSON.stringify(data) };
  };
  const sort = { hotel_cash_tracking: 'created_at', hotel_shift_open: 'id_company' };
  const out = [];
  for (const m of ['hotel_rooms', 'hotel_guests', 'hotel_bookings', 'hotel_room_inspections', 'hotel_maintenance_tickets', 'hotel_assets', 'hotel_expenses',
    'hotel_capital', 'hotel_booking_payments', 'hotel_cash_movements', 'hotel_audit_log', 'hotel_period_closes', 'hotel_cash_tracking',
    'hotel_payment_method_corrections', 'hotel_expense_method_corrections', 'hotel_shift_cuts', 'hotel_shift_open']) {
    const a = await read(v5, m, sort[m] ?? 'id'), b = await read(v6, m, sort[m] ?? 'id');
    out.push({ modelo: m, v5: `${a.status} / ${a.rows}`, v6: `${b.status} / ${b.rows}`, igual: a.status === 200 && b.status === 200 && Array.isArray(JSON.parse(a.data ?? 'null')) && a.data === b.data });
  }
  console.table(out);
})();
```

Esperado: `igual` en `true` en las 17 filas. Si una sale en `false`, repite una vez (alguien pudo guardar algo entre las dos lecturas). Si sigue, **detente** y no muevas
ese modelo. La tabla muestra solo conteos; no compartas el contenido de las respuestas.

## Parte 3: llevar `develop` a `main` (solo si las Partes 1 y 2 están OK)

No cambia ninguna pantalla. Hace falta para que la siguiente comparación contra `main` no marque diferencia.

## Después: mover las pantallas, una etapa por PR

Cada etapa agrega modelos a `V6_HOTEL_MODELS` en
[`hotel-gateway.ts`](../../../hosting3m-workspace/projects/hotel-erp/src/app/core/gateway/hotel-gateway.ts) (y a su prueba). Deshacerla es quitarlos.

| Etapa | Modelos | Cuándo |
|---|---|---|
| 2a | `hotel_guests` (datos personales) | Al terminar este runbook |
| 2b | `hotel_rooms`, `hotel_room_inspections`, `hotel_maintenance_tickets`, `hotel_assets` | Con 2a unos días en uso sin fallas |
| 2c | `hotel_bookings` | Después del ajuste de IVA e ISH |
| 2d | Dinero: `hotel_expenses`, `hotel_capital`, `hotel_booking_payments`, `hotel_cash_movements`, `hotel_cash_tracking`, `hotel_payment_method_corrections`, `hotel_expense_method_corrections`, `hotel_shift_cuts`, `hotel_shift_open`, `hotel_period_closes`, `hotel_audit_log` | Al final, lejos de un cierre de mes |
| 3 | Retirar `v5/CRUD` y su regla de Cloudflare | Cuando ninguna pantalla lo use. `hotel-website` solo lo llama para reseñas, que están apagadas |

`v4/CRUD`, `v4/Build Query` y `v4/Normalize` siguen publicados: los usa `Mayo Contact`, de otro proyecto.

## Rollback

En n8n vacía el lienzo, importa el respaldo de la Parte 2, **Save** y **Publish**. Descárgalo y compáralo con el respaldo: debe decir `No differences.` No hay datos que
corregir. Si ya se movió algún modelo, primero publica el Hotel ERP con `V6_HOTEL_MODELS` vacía.

## Pruebas hechas

- [`v5/tests/test_hotel_v6_parity.mjs`](../v5/tests/test_hotel_v6_parity.mjs): ejecuta el código real de `v5` y `v6` sobre dos copias de una base desechable con las propuestas
  H010 a H018, y compara respuestas, filas guardadas y bitácora. Corre en CI con las pruebas de `v5`.
- [`tests/test_agri_sale_sp.mjs`](./tests/test_agri_sale_sp.mjs): al quitar los cambios fijados en [`hotel_models_edits.json`](./tests/hotel_models_edits.json), el workflow vuelve a ser
  idéntico al anterior.
- **Sin probar:** el nodo Postgres de n8n contra la base real. Lo cubre la comprobación de la Parte 2.
