# Guía de traspaso: Hotel ERP (`hotel-erp`)

Para quien recibe el mantenimiento del Hotel ERP, la intranet del hotel. Cubre **solo este proyecto**. Los demás proyectos
del repositorio (sitio hosting3m.com, Agro ERP, workflows de n8n, etc.) se entregan por separado y no se tocan desde aquí.

> El repositorio es **público**. Aquí no van contraseñas, tokens, usuarios de servidor, rutas del servidor, IDs internos,
> nombres de clientes o huéspedes, correos de usuarios, saldos ni montos reales. Las credenciales se entregan por un gestor
> de contraseñas, nunca por chat ni en un archivo.

Prompt para empezar con un asistente de IA: [`STARTER_PROMPT.md`](STARTER_PROMPT.md).

## 1. Qué es el ERP

- Intranet del hotel en Angular 21 (standalone y signals): panel de habitaciones, reservas, check-in y check-out, cobros,
  limpieza, mantenimiento, huéspedes, inventario, corte de caja, caja y gastos, indicadores, conciliación, cierre de mes y bitácora.
- **Está en uso diario con datos reales.** Producción: `hotelerp.hosting3m.com`, compilado con `production-next`
  (interfaz next). Usuarios reales: el dueño (ADMIN) y una cuenta de recepción.
- **Sin backend propio:** todo pasa por el gateway `v5/CRUD` de n8n (datos; Personal usa `v6/CRUD`) y `v3` (token, vía `core-auth`). Los errores
  de la base llegan como HTTP 200 con `error: true`: hay que revisar siempre el cuerpo de la respuesta.
- **No hay base de desarrollo.** Para probar sin tocar datos reales: la configuración `demo` (datos ficticios en el
  navegador) o la empresa de pruebas H001 dentro de la base de producción.
- Pantallas y rutas: [`README.md`](../README.md). Tablas por pantalla y permisos: [`ARCHITECTURE.md`](../ARCHITECTURE.md).

## 2. Orden de lectura (primer día)

1. [`README.md`](../README.md): pantallas, configuraciones, cómo correrlo y limitaciones.
2. [`CLAUDE.md`](../CLAUDE.md) del proyecto: **reglas duras**, errores ya cometidos, deuda y comandos. Es el documento más importante.
3. [`ARCHITECTURE.md`](../ARCHITECTURE.md) y [`contrato-backend.md`](contrato-backend.md): estructura y formato de respuestas y errores del gateway.
4. [`GUIA-OPERACION.md`](GUIA-OPERACION.md): cómo lo usa el hotel cada día (primera versión aprobada por el dueño, 2026-12-19), y
   [`REGLAS-DE-NEGOCIO.md`](REGLAS-DE-NEGOCIO.md): qué decide el sistema, por qué y dónde está cada regla.
5. [`deploy/produccion.md`](deploy/produccion.md): cómo llega a producción, verificación y rollback.
6. [`database/proposals/README.md`](../database/proposals/README.md): cambios de base (H001 a H018) y cuáles están aplicados.
7. [`CHANGELOG.md`](../CHANGELOG.md) y el índice [`docs/README.md`](README.md).
8. Del repositorio raíz: `CONTRIBUTING.md` (commits, secretos) y las secciones "Despliegue" y "Deuda técnica" del `CLAUDE.md` raíz.

## 3. Accesos que hay que entregar

Solo nombres genéricos. Marca cada uno cuando el nuevo responsable confirme que entra. Al terminar el traspaso, el dueño
revisa quién conserva acceso y rota lo que se haya compartido.

| Acceso | Para qué | Nivel sugerido |
|---|---|---|
| GitHub: colaborador del repositorio | ramas, PRs, revisar CI | escritura; sin permiso para saltarse las reglas de rama |
| Cuentas de la empresa de pruebas (H001) | probar pantallas en producción sin tocar datos del hotel | ADMIN y EDITOR sintéticas |
| Cuenta propia en el ERP del hotel | solo si va a dar soporte a recepción | la mínima necesaria; nunca la del dueño |
| Panel de hosting (Plesk) del sitio `hotelerp` | revisar la acción de despliegue | lectura; los cambios los hace el dueño |
| Editor de n8n | cambios al gateway `v5/CRUD` o a su lista de modelos | por acuerdo aparte |
| Cloudflare (zona del dominio) | regla WAF de `crud/v5/` al agregar un modelo | por acuerdo aparte; normalmente el dueño |
| SSH al servidor y base de datos | aplicar propuestas `H###` con su runbook | **se queda con el dueño**; la base tiene datos personales de huéspedes |

Sin acceso a la base, el nuevo responsable escribe la propuesta y sus pruebas, y el dueño la aplica.

## 4. Cómo se trabaja

- Todo cambio va en una **rama nueva** con PR a `develop`. Nunca se escribe directo en `develop` ni en `main` (las
  reglas de rama lo impiden).
- Commits en inglés con Conventional Commits y alcance: `feat(hotel-erp): ...`, `fix(hotel-erp): ...`,
  `docs(hotel-erp): ...`. Documentación y textos de pantalla en español de México.
- **CI corre las pruebas del ERP y compila `production-next`;** aun así, antes de cada PR, correr `npx ng test hotel-erp --watch=false` y
  `npx ng build hotel-erp --configuration=production-next`, y anotar el resultado en el PR.
- **Liberar** (`develop` → `main`) **es publicar:** `main` es lo que se publica (`docs/ops/panel_autodeploy/`), y además incluye
  el sitio público, Agro ERP y `hotel-website`. Antes de liberar, revisar qué más lleva `develop`.
- Un cambio que dependa de base de datos o de n8n no llega a `main` hasta aplicar y verificar esas partes con su
  runbook. El frontend siempre va al final.
- Un cambio de pantalla actualiza el README y la guía de operación en el mismo PR.

## 5. Reglas que no se rompen (resumen; el detalle está en `CLAUDE.md`)

- Nada de secretos, datos de huéspedes, saldos ni datos del servidor en el repo, en capturas ni en el build.
- `environment.ts` apunta a producción: `ng serve` con él lee y escribe datos reales. Para revisar pantallas, usar `demo`.
- Toda mutación revisa `error: true` y muestra el error al usuario (`assertWritten`).
- Fechas: el hotel opera en UTC-6. Nunca `toISOString()` para obtener un día.
- Cambios de base solo como propuesta `H###` (dry run, pruebas en contenedor desechable, rollback, state_check y
  runbook). Nunca SQL suelto en producción. Todo modelo nuevo va al `Model Allowlist` de `v5` y a la regla de Cloudflare.
- Cambios para producción en la interfaz next. La clásica se conserva solo como rollback.
- Las pruebas no se desactivan ni se saltan para que pase un PR.

## 6. Primer día, sin tocar producción

Desde `hosting3m-workspace/`:

```sh
npm ci
npx ng build ui-pdf-export && npx ng build ui-chat
npx ng serve hotel-erp --configuration=demo      # datos ficticios, sin backend
npx ng test hotel-erp --watch=false
```

Para compilar `production-next` hace falta un `environment.ts` local copiado de `environment.example.ts`
([deploy/environment.md](deploy/environment.md)). No lo uses con `ng serve` salvo que sepas que vas a escribir en
producción.

Si todo funciona, abre un PR pequeño de prueba (por ejemplo, una corrección de texto) para recorrer el ciclo completo con el dueño.

## 7. Estado y pendientes (2026-12-29)

Todo lo descrito en la sección "Sin publicar" del [`CHANGELOG.md`](../CHANGELOG.md) ya está en producción; H017 y H018 están aplicadas.

- 🔴 Migrar el resto del hotel de `v5/CRUD` a `v6/CRUD`, por etapas. Personal ya usa `v6` y `v5` ya revisa el acceso vigente en cada petición.
  Lo siguiente es importar `v6/CRUD` con [`HOTEL_MODELS_RUNBOOK.md`](../../../../workflows/06-dynamic-crud-engine/v6/HOTEL_MODELS_RUNBOOK.md).
- 🟡 **Enero de 2027:** ajustar IVA e ISH en reservas con factura. No tocarlo antes; el dueño confirmó el 2026-12-27 que el precio capturado ya los incluye.
- 🟡 Decidir si las reseñas del sitio público serán visibles.
- Dato pendiente del panel: comando exacto de la acción y carpeta publicada (`deploy/produccion.md`).
- Lista completa: "Deuda conocida" del `CLAUDE.md`, "Limitaciones conocidas" del README y sección 11 de [`REGLAS-DE-NEGOCIO.md`](REGLAS-DE-NEGOCIO.md).

Actualiza esta guía si cambia el flujo o la lista de accesos.

## 8. Checklist de entrega

- [ ] El nuevo responsable leyó las secciones 2 y 5.
- [ ] Accesos de la sección 3 entregados por gestor de contraseñas y probados.
- [ ] Corrió la sección 6 en su equipo (pruebas en verde).
- [ ] Hizo un PR de prueba y lo liberó acompañado del dueño.
- [ ] Sabe a quién avisar si algo falla en producción y cómo hacer rollback ([deploy/produccion.md](deploy/produccion.md), sección 4).
- [ ] El dueño revisó qué accesos quedan activos y rotó los compartidos.
