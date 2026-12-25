# LOCAL como copia de producción

> **No cambia producción.** De producción solo lee: un `pg_dump` y consultas en una sesión de solo lectura. No aplica el recuadro ⛔ de los
> runbooks: aquí no hay nada que publicar.
> Reemplaza a la restauración diaria (`pg-backup-restore.timer`), que ya no existe en la laptop y mezclaba objetos viejos con los nuevos.

## Qué hace

`refresh_local_copy.sh` restaura producción en una base **nueva**, la compara y después intercambia los nombres. Nunca borra ni sobrescribe una base.

| Comando | Qué hace |
|---|---|
| `status` | Solo lee. Lista las bases locales y los workflows activos del n8n local (`H` tiene horario, `S` puede enviar mensajes) |
| `create` | Crea `hosting3m_copy_<fecha>` con los datos de producción. `hosting3m_db` no se toca |
| `swap <copia>` | `hosting3m_db` pasa a `hosting3m_before_<fecha>` y la copia pasa a `hosting3m_db` |
| `undo <anterior>` | Regresa la base anterior. La copia se conserva con otro nombre |

## Datos personales

La copia trae datos reales de **toda** la base, también del hotel: nombres, teléfonos, correos y contraseñas cifradas de los usuarios.

- **No trae** la llave que descifra CURP, RFC y NSS, ni sus valores: las columnas `*_enc` y `companys.metadata` (`curp`, `rfc`) quedan vacías en la copia,
  o con el texto `REMOVED` si la columna es obligatoria (`employee_credentials`).
  Quedan los hashes con los que se buscan duplicados. LOCAL recibe su propia llave, así que las altas de prueba con CURP funcionan.
- El volcado se guarda en una carpeta temporal privada y se destruye al terminar.
- No la compartas ni la entregues con el proyecto ([`HANDOFF.md`](../../docs/HANDOFF.md), sección 3).

## Pasos

En la laptop, no en el servidor. Desde esta carpeta:

1. Revisa el n8n local:
   ```sh
   bash refresh_local_copy.sh status
   ```
   **Si un workflow tiene `H` o `S`, desactívalo en el n8n local antes del paso 3.** Con datos reales podría enviar mensajes a personas reales.
2. Crea la copia:
   ```sh
   bash refresh_local_copy.sh create
   ```
   Debe decir `structure: identical` y `DONE`. Si los conteos difieren, solo es normal en tablas en las que alguien escribió en ese momento.
3. Intercambia los nombres:
   ```sh
   bash refresh_local_copy.sh swap <copia que imprimió create>
   ```
   No hace falta reiniciar n8n: se vuelve a conectar por nombre. Si responde `open connection(s)`, cierra tus clientes de base y espera un minuto.
   Detén el n8n local solo si sigue igual, y antes desactiva ahí el agente de WhatsApp: al arrancar, su disparador puede volver a registrarse en Meta.
4. Entra a la pantalla en LOCAL y revisa que la empresa de pruebas (3) aparezca con sus animales.

**Si algo falla:** `ABORT` significa que `hosting3m_db` no cambió. Después del paso 3, regresa con el comando `undo` que imprimió `swap`.

## Antes de ensayar una migración

La copia es del momento en que se creó. Crea una nueva si producción recibió migraciones después. Con la copia, el `state_check` de LOCAL
debe dar el mismo estado que en producción.

## Pruebas del script

Probado con dos servidores PostgreSQL 15 desechables y `ssh`/`docker` simulados: copia e intercambio completos, regreso, conexiones abiertas,
copia sin terminar, diferencia de estructura, diferencia de conteos, y rechazo si LOCAL y producción son el mismo servidor, si Docker apunta a
otra máquina o si se corre como root.
