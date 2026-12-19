# Compilación `production-next` (interfaz nueva del Hotel ERP)

`production-next` es una configuración de compilación de la app `hotel-erp`, y es la que usa producción desde
diciembre de 2026. Es la compilación `production` con **un solo** cambio en tiempo de compilación: `ui-variant.ts` se
reemplaza por `ui-variant.next.ts`, que sirve las pantallas nuevas ("next") de login, estructura, panel, limpieza y
mantenimiento. No registra interceptores HTTP ni datos sintéticos: cada petición pasa por la misma cadena y el mismo
gateway que la interfaz clásica.

| | `production` | `production-next` | `demo` |
|---|---|---|---|
| Interfaz | clásica | next | next |
| Archivo de entorno | el `environment.ts` del despliegue | el `environment.ts` del despliegue | `environment.demo.ts` (endpoints de marcador) |
| Marca, index, manifest, `sw.js` | producción | producción (mismos archivos) | demo |
| Interceptor de datos falsos | no | **no** | sí |

La fila "Marca, index, manifest, `sw.js`" compara las tres configuraciones entre sí y sigue siendo cierta después del
cambio de iconos de la PWA ([`../changes/2026-12-08_pwa-icon-refresh.md`](../changes/2026-12-08_pwa-icon-refresh.md)):
`production` y `production-next` comparten los mismos archivos de `public/`, ahora con los iconos, el nombre
("AdminHotel ERP") y los colores (`#0B3D2E`) nuevos, y `demo` conserva los suyos. Los registros anteriores al
2026-12-08 que dicen que el manifest o `sw.js` son "idénticos byte a byte" describen solo esos cambios, no los archivos
actuales.

## Diferencias con `production`

- Solo el cambio de variante cambia el comportamiento.
- Se agregan los estilos de next (`theme-hotel.scss`, limitados a `body.theme-hotel`) y sus fuentes locales, porque las
  pantallas next los necesitan. Son los mismos archivos que usa la compilación `demo`.
- Presupuestos, hashing, optimización y source maps son iguales que en `production`.

## Comando de la acción de despliegue del panel

El proyecto Angular se renombró de `dashboard` a `hotel-erp` (2026-12): una acción que todavía diga `dashboard` falla.

```sh
npm run build -- hotel-erp --configuration production-next
```

El despliegue sigue escribiendo su propio `environment.ts` (endpoints y `paymentInstructions`) antes de compilar, como
explica [`environment.md`](environment.md). En este repositorio solo hay marcadores. Procedimiento completo:
[`produccion.md`](produccion.md).

## Rollback

Cambia el comando de la acción a `npm run build -- hotel-erp --configuration production` y despliega otra vez. Esta
configuración no modifica la compilación `production`. Los navegadores con la app instalada (PWA) toman la compilación
anterior en su siguiente carga.

## Otros sitios

Un sitio que sirva la interfaz clásica conserva el comando `production` y no se ve afectado. Solo el sitio cuya acción
usa `production-next` sirve la interfaz nueva.

## Verificaciones antes de anunciar

1. La compilación no muestra errores de presupuesto.
2. La salida no contiene marcadores del demo (`demo-mock`, `demo-store`, `demo.invalid`).
3. Inicia sesión con una cuenta de la empresa de pruebas (ADMIN y no ADMIN): login, selección de empresa si la pide,
   panel, limpieza, mantenimiento y botón de gasto.
4. Abre el PDF de una reserva y revisa el bloque de forma de pago.
