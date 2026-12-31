# Rendimiento con 200 usuarios antes y después de cambiar bcryptjs

Evidencia del [ADR-0037](../../0037-hash-contrasenas-bcrypt-nativo.md). Mediciones del 30 de diciembre de 2026, en local.

## Entorno

Contenedor Linux de 4 núcleos y 15 GB, con todo adentro: backend, PostgreSQL, k6 1.4.0 y, según el caso, el stub o el servicio de IA real. Base de 2.000 usuarios y 1.000 reportes, salvo que se indique otra cosa. Una sola foto para todos los reportes. Los resultados son indicativos y no representan un servidor de producción.

- **Antes:** `main` en el commit `46b358c`.
- **Después:** `bcrypt` nativo y reportes paginados de a 24 (#339).

## Causa

Perfil de CPU de 30 s del hilo principal del backend con 200 usuarios:

| Parte | Antes | Solo con `bcrypt` nativo |
|---|---|---|
| Hash de contraseñas | 91,8 % | 0 % |
| Serialización y envío de respuestas | 3,0 % | 6,0 % |
| Prisma | 1,9 % | 4,3 % |
| Sin uso | 0,1 % | 84,3 % |

Crear un reporte encadena varias consultas y cada una espera su turno en el hilo principal. Por eso era la operación más lenta, aunque la demora no estaba en su código.

## Prueba de carga con 200 usuarios

`perf/load.js` con `PERF_SCALE=0.25` y el stub de IA. p95 en ms:

| Operación | Antes | Después |
|---|---|---|
| Listado | 1.669 | 4 |
| Detalle | 10.302 | 5 |
| Creación | 11.684 | 14 |
| Coincidencias | 11.618 | 8 |
| Mis reportes | 10.394 | 6 |
| Inicio de sesión (informativo) | 3.630 | 242 |
| Solicitudes fallidas | 0,43 % | 0 % |

En el escalón de 500 usuarios, el p95 de la creación pasó de 40.037 a 20 ms. En la corrida de antes fallaron 55 de 446 creaciones por conexiones cortadas; en la de después, ninguna de 975.

## Con 10.000 reportes

Escenario corto de 200 usuarios (20 s de subida, 10 s de espera y 60 s medidos) con la misma mezcla. p95 en ms:

| Operación | `bcrypt` nativo sin paginar | `bcrypt` nativo y paginado |
|---|---|---|
| Listado | 2.001 | 14 |
| Detalle | 2.944 | 7 |
| Creación | 4.896 | 17 |

Los dos cambios son necesarios: sin paginar, el problema vuelve cuando crece la cantidad de reportes.

## Con el servicio de IA real

Mismo escenario corto, con 1.000 reportes, D-FINE-N, DINOv2 y Redis. p95 en ms:

| Operación | Antes | Después (dos corridas) |
|---|---|---|
| Listado | 1.346 | 9 y 8 |
| Detalle | 35.371 | 11 y 10 |
| Creación | 35.354 | 687 y 586 |

La creación sigue por encima del límite de 500 ms del RNF-01. Al crear, el backend espera a que la IA confirme que hay un animal en la foto, y ese análisis compite por el procesador con el cálculo de los vectores de los reportes anteriores.
