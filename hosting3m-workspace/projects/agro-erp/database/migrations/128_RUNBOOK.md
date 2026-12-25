> ⛔ **NO MERGEAR A `main` HASTA COMPLETAR LAS PARTES 1 Y 2** (base de datos y n8n, verificadas con sus huellas).
> Un merge a `main` puede llegar a producción sin más confirmación: si el frontend se despliega antes, registrar un parto desde Sanidad falla en producción.

> **Estado: COMPLETO en producción (2026-12-25), salvo la prueba en pantalla.** Resultados en "Pruebas hechas".

# Runbook 128: "Parto Registrado" en Sanidad da de alta a la cría

## Por qué

Sanidad guardaba una nota `PARTO` en la madre y nada más: no creaba la cría ni el evento de nacimiento, y la madre seguía como preñada. El
asistente sí lo hace bien, con `sp_repro_register_birth` (migración 087). La pantalla pasa a usar ese mismo procedimiento.

## Qué cambia

| Parte | Objeto | Cambio |
|---|---|---|
| 1 | `sp_register_birth_panel` (nueva) | Revisa que quien captura sea `ADMIN` o `EDITOR` de la empresa, toma la especie de la madre y llama a `sp_repro_register_birth` |
| 1 | `crud_models`, modelo `register_birth_panel` (nuevo) | Solo `call_sp`, para `ADMIN` y `EDITOR` |
| 2 | `v6/CRUD`, nodo `Build Query` | Una entrada nueva en `spConfigByModel` |
| 3 | Sanidad | Con "Parto Registrado" pide el sexo de la cría y, opcional, su peso. Si la madre ya tiene un parto cercano, pide confirmar |

⚠️ **`v6/CRUD` es el gateway compartido:** lo usa todo Agro ERP. La entrada nueva no cambia las existentes; el hotel usa `v5/CRUD`.

No cambian tablas, animales ni funciones que ya existían. La empresa sale del encabezado que el gateway ya comprobó y el correo, del token. El
procedimiento rechaza una madre de otra empresa, vendida, muerta o que no sea hembra bovina, una fecha futura o de hace más de un año, y un parto repetido.

## Parte 1: base de datos

**Primero en LOCAL y luego en producción, en la misma sesión.** En LOCAL son los mismos pasos sin `ssh vps '...'`. Corre todo desde
`hosting3m-workspace/projects/agro-erp/database/migrations`, un paso a la vez, y sigue solo si el resultado es el esperado.

0. **Pruebas, solo en LOCAL** (todo se revierte; usuarios, animales y partos son ficticios). `other` es otra empresa ganadera activa:

   ```sh
   docker cp 128_panel_birth.sql n8n-enterprise-db:/tmp/
   docker cp 128_rollback.sql n8n-enterprise-db:/tmp/
   docker cp 128_tests.sql n8n-enterprise-db:/tmp/
   docker exec n8n-enterprise-db psql -X -v ON_ERROR_STOP=1 -v tenant=3 -v other=5 -U n8n_user -d hosting3m_db -f /tmp/128_tests.sql
   ```

   Esperado: `128 tests: ALL OK` y `ROLLBACK`.

1. **Estado ANTES (solo lectura):**

   ```sh
   ssh vps 'docker exec -i n8n-enterprise-db psql -X -v ON_ERROR_STOP=1 -v expect=before -U n8n_user -d hosting3m_db' < 128_state_check.sql 2>&1 | tee ~/128_before.txt
   ```

   Esperado: `STATE OK: before`. Con `STATE FAIL`, **detente**. La tabla `BIRTHS NOTED IN THE HEALTH FORM` dice cuántos partos se anotaron en
   Sanidad por empresa y cuántos no tienen un nacimiento registrado cerca (`without_birth`): son crías que quizá falten en el censo.

2. **Respaldo, y comprobar que se puede leer** (debe mostrar el tamaño y un número mayor que 0):

   ```sh
   ssh vps 'umask 077; mkdir -p ~/backups && docker exec n8n-enterprise-db pg_dump -Fc -U n8n_user -d hosting3m_db > ~/backups/pre_128.dump && ls -lh ~/backups/pre_128.dump && docker exec -i n8n-enterprise-db pg_restore --list < ~/backups/pre_128.dump | grep -c "TABLE DATA"'
   ```

3. **Dry run** (hace todo y lo revierte):

   ```sh
   ssh vps 'docker exec -i n8n-enterprise-db psql -X -v ON_ERROR_STOP=1 -U n8n_user -d hosting3m_db' < 128_panel_birth.sql
   ```

   Esperado: `128: OK` y `*** DRY RUN: 128 rolled back ***`. Con `ABORT`, **detente**: no se cambió nada.

4. **Aplicar:**

   ```sh
   ssh vps 'docker exec -i n8n-enterprise-db psql -X -v ON_ERROR_STOP=1 -v apply=true -U n8n_user -d hosting3m_db' < 128_panel_birth.sql
   ```

   Debe terminar en `*** 128 COMMITTED ***`.

5. **Estado DESPUÉS (solo lectura):**

   ```sh
   ssh vps 'docker exec -i n8n-enterprise-db psql -X -v ON_ERROR_STOP=1 -v expect=applied -U n8n_user -d hosting3m_db' < 128_state_check.sql 2>&1 | tee ~/128_after.txt
   ```

   Esperado: `STATE OK: applied` y el bloque `FINGERPRINTS` igual al del paso 1, salvo que alguien haya registrado algo entre los dos.

## Parte 2: n8n (solo el dueño, desde el editor; nunca `n8n import:workflow`)

[`OPERACION.md`](../../docs/OPERACION.md), sección 4, dice que el gateway no se importa desde esa guía porque es compartido. **Este runbook es la
excepción:** usa sus pasos con el workflow `v6/CRUD` y estas variables, fuera de las horas de captura:

```sh
DESCARGA="$HOME/Descargas/v6_CRUD.json"     # ajusta al nombre del archivo descargado
ARCHIVO=workflows/06-dynamic-crud-engine/v6/v6-crud.json
NODOS=("Build Query")
```

- Producción contra `main` debe decir `No differences.` Si no, **detente**: hay un cambio hecho a mano.
- El respaldo contra `NUEVO.json` debe marcar **solo** `Build Query`.
- Después de publicar, la descarga nueva contra `NUEVO.json` debe decir `No differences.`
- Comprueba enseguida que la app siga leyendo y guardando: abre Censo Biológico y registra un pesaje a un animal de prueba en la empresa 3.

## Parte 3: pantalla (solo si las Partes 1 y 2 están OK)

Lleva `develop` a `main` ([`OPERACION.md`](../../docs/OPERACION.md), sección 2). Prueba **solo en la empresa de pruebas (3)**, con una vaca de prueba:

| Acción en Sanidad | Esperado |
|---|---|
| "Parto Registrado" sin elegir sexo | Pide el sexo; no guarda nada |
| Elegir "Hembra" y guardar | Aviso de parto registrado. En el censo aparece una becerra nueva; si la madre estaba preñada, queda vacía |
| Repetir con "Macho" en la misma madre | Avisa que ya tiene un parto cercano y no guarda hasta confirmar. **Cierra sin confirmar** |

La cría de prueba queda guardada en la empresa 3.

## Rollback

Al revés: pantalla, n8n y base.

- **Pantalla:** revierte el PR y haz un release.
- **n8n:** vacía el lienzo, importa el respaldo, **Save** y **Publish**.
- **Base:** cierra el modelo y desactiva la función. No borra nada y conserva las crías ya registradas:

  ```sh
  ssh vps 'docker exec -i n8n-enterprise-db psql -X -v ON_ERROR_STOP=1 -U n8n_user -d hosting3m_db' < 128_rollback.sql                  # dry run
  ssh vps 'docker exec -i n8n-enterprise-db psql -X -v ON_ERROR_STOP=1 -v apply=true -U n8n_user -d hosting3m_db' < 128_rollback.sql    # aplicar
  ssh vps 'docker exec -i n8n-enterprise-db psql -X -v ON_ERROR_STOP=1 -v expect=rolled_back -U n8n_user -d hosting3m_db' < 128_state_check.sql
  ```

## Pruebas hechas

- En una base desechable (PostgreSQL 16) con tablas mínimas y las migraciones 084, 085 y 087: `128_tests.sql` (T1 a T5: roles, empresa ajena, madre no
  válida, alta de la cría, repetidos, gemelos, especie y rollback) y el ciclo antes, dry run, aplicar, rollback y aplicar otra vez.
- `test_v6_panel_sp.mjs` y `test_agri_sale_sp.mjs` ejecutan el código real de `Build Query`.
- La 088 (servicio ligado al parto) no se cargó en la base desechable.

**Resultados del 2026-12-25:**

| Paso | Resultado |
|---|---|
| Pruebas en LOCAL (copia de producción) | T1 a T5 `OK` |
| Respaldo de producción | Legible, 135 tablas con datos |
| Partos anotados antes en Sanidad | Ninguno: no hay crías por recuperar |
| Aplicar en LOCAL y en producción | `128 COMMITTED` |
| Estado después, producción | `STATE OK: applied`; las cuatro huellas iguales |
| `v6/CRUD` contra `main`, antes de importar | `No differences.` |
| `v6/CRUD` descargado después de importar, con `--meta` | `No differences.` El primer intento usó por error el archivo de otro workflow; n8n rechazó publicarlo |
| Release #1576 | Publicado; cambió el nombre de `main-*.js` |
| Pesaje y "Parto Registrado" en pantalla, empresa 3 | **Pendiente** |

## Fuera de este cambio

- **Los partos que ya se anotaron en Sanidad no crean cría.** No se rellenan solos: falta el sexo. El paso 1 da el conteo; cada caso se
  registra con el asistente (como parto histórico si tiene más de un año).
- El modelo antiguo `nacimiento` sigue abierto hasta aplicar la 089; esta pantalla no lo usa.
