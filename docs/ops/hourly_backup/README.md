# Respaldo por hora de la base (VPS)

[`hosting3m-hourly-db-backup.sh`](hosting3m-hourly-db-backup.sh) guarda cada hora una copia cifrada de `hosting3m_db`, la base de las aplicaciones. Complementa el
[respaldo diario](../daily_backup/README.md), que es el completo: el de cada hora **no** incluye `n8n_db`, la configuración, los XML de CFDI ni los archivos subidos.

> **Estado (2026-12-26):** en operación, en el minuto 7 de cada hora, según la revisión del servidor hecha con el dueño. El encabezado del script todavía dice
> `PROPOSAL (not installed)`; es un texto anterior a la instalación. La copia instalada es idéntica a la del repositorio (SHA-256 comparado el 2026-12-29).

## Qué hace

1. Vuelca la base con `pg_dump` a memoria (`/dev/shm`): el volcado sin cifrar nunca toca el disco.
2. Lo valida con `pg_restore --list` y con un tamaño mínimo.
3. Lo cifra con la llave **pública** GPG del respaldo diario y lo publica junto con su suma SHA-256.
4. Borra las copias por hora de más de 48 horas, solo si la de esta corrida existe.
5. Avisa a Healthchecks al empezar, al terminar y si falla.

| Dato | Valor |
|---|---|
| Salida | `hourly_hosting3m_db_<ts>.dump.gpg` y `SHA256SUMS_hourly_<ts>`, en la misma carpeta del respaldo diario |
| `<ts>` | Hora UTC |
| Alertas | Variable `HC_HOURLY_URL` en el archivo de monitoreo del servidor; nunca en el repositorio |
| Copia fuera del servidor | La laptop del dueño la descarga con el mismo proceso del respaldo diario |

## Probar sin cambiar nada

En el servidor: `hosting3m-hourly-db-backup.sh --dry-run`. Vuelca, valida y cifra en una carpeta temporal, dice qué haría y no publica, no borra ni avisa.

## Restaurar

Igual que el diario: [`BACKUP_RESTORE_TEST.md`](../BACKUP_RESTORE_TEST.md). `restore_test.sh` elige por su cuenta el respaldo **diario** más reciente. Restaura siempre en un
contenedor desechable; volver a poner una copia en producción es una operación aparte que aprueba el dueño.
