# Registro de decisiones de arquitectura (ADR)

Cada decisión de arquitectura o tecnología del proyecto tiene un ADR corto en esta carpeta. El motivo lo aporta el equipo; no se infiere.

## Cómo usarlo

1. Copiar [`0000-plantilla.md`](0000-plantilla.md) como `NNNN-slug.md` con el siguiente número libre.
2. Completar los campos con el motivo dado por el equipo y agregar una fila al índice, en la misma PR.
3. Un ADR `Aceptada` no se edita. Si la decisión cambia, crear un ADR nuevo que enlace al anterior; el anterior solo cambia su Estado a `Reemplazada por ADR-XXXX`.

## Numeración

- C01-C17 corresponden a ADR-0001 a ADR-0017, y CX01 (criterio de evolución tecnológica) a ADR-0018.
- Las decisiones C18 en adelante se numeran a partir de ADR-0019, en orden.
- La columna C-ID vincula cada ADR con su candidato de decisión.

## Índice

| ADR | Título | Estado | Responsables | C-ID | Reemplaza / Reemplazada por |
|---|---|---|---|---|---|
| [ADR-0001](0001-monorepo-y-dos-backends.md) | Monorepo y separación en dos backends | Aceptada | Matías Alvarado | C01 | — |
| [ADR-0002](0002-express-5-typescript-zod.md) | Backend con Express 5, TypeScript y Zod en capas | Aceptada | Franco Marín | C02 | — |
| [ADR-0003](0003-postgresql-postgis-pgvector.md) | Una sola base de datos, PostgreSQL 16 con PostGIS y pgvector | Aceptada | Gabriel Valdivieso | C03 | — |
| [ADR-0004](0004-prisma-5-orm.md) | Prisma 5 como ORM y única fuente de migraciones | Aceptada | Gabriel Valdivieso | C04 | — |
| [ADR-0005](0005-fastapi-servicio-ia.md) | Servicio de IA con FastAPI | Aceptada | Agustín Díaz; Matías Alvarado | C05 | — |
| [ADR-0006](0006-stack-frontend.md) | Stack del frontend con React 19, Vite, TypeScript, Tailwind 3 y React Router 6 | Aceptada | Gabriel Valdivieso | C06 | — |
| [ADR-0007](0007-estado-y-datos-frontend.md) | Estado y datos en el frontend con TanStack Query, zustand y Axios | Aceptada | Gabriel Valdivieso; Agustín Díaz | C07 | — |
| [ADR-0008](0008-cloudflare-r2-urls-prefirmadas.md) | Cloudflare R2 con subida directa mediante URLs prefirmadas | Aceptada | Agustín Díaz | C08 | — |
| [ADR-0009](0009-mapas-leaflet-osm-nominatim-postgis.md) | Mapas con Leaflet y OpenStreetMap, Nominatim y PostGIS | Aceptada | Gabriel Valdivieso; Agustín Díaz; Matías Alvarado | C09 | — |
| [ADR-0010](0010-flujo-git-ramas-personales.md) | Flujo de trabajo con Git, ramas personales y revisión obligatoria | Aceptada | Matías Alvarado | C10 | — |
| [ADR-0011](0011-imagen-docker-postgres.md) | Imagen Docker de PostgreSQL con base oficial y PGDG | Aceptada | Gabriel Valdivieso | C11 | — |
| [ADR-0013](0013-dimension-embedding-512.md) | Dimensión del embedding de 512 | Reemplazada | Agustín Díaz; Matías Alvarado; Gabriel Valdivieso | C13 | Reemplazada por [ADR-0021](0021-modelo-embeddings-dinov2.md) |
| [ADR-0014](0014-parametros-matching.md) | Parámetros del matching | Pendiente | Agustín Díaz; Gabriel Valdivieso; Matías Alvarado | C14 | — |
| [ADR-0016](0016-moderacion-hibrida.md) | Moderación híbrida con filtro automático por IA y denuncias de usuarios | Aceptada | Franco Marín; Agustín Díaz; Matías Alvarado; Gabriel Valdivieso | C16 | — |
| [ADR-0017](0017-flyers-canvas.md) | Flyers con plantilla fija dibujada con canvas | Aceptada | Matías Alvarado; Agustín Díaz | C17 | — |
| [ADR-0018](0018-criterio-evolucion-tecnologica.md) | Criterio de evolución tecnológica | Aceptada | Equipo (Matías Alvarado, PM) | CX01 | — |
| [ADR-0019](0019-comercio-perfil-no-rol.md) | El comercio es un perfil del usuario y no un rol | Aceptada | Agustín Díaz; Matías Alvarado | C28 (parte) | — |
| [ADR-0020](0020-sitio-web-del-informe.md) | Sitio web del informe con Material for MkDocs en GitHub Pages | Pendiente | Matías Alvarado | — | — |
| [ADR-0021](0021-modelo-embeddings-dinov2.md) | Modelo de embeddings DINOv2 ViT-B/14 para el matching | Aceptada | Agustín Díaz | C13 | Reemplaza a [ADR-0013](0013-dimension-embedding-512.md) |
| [ADR-0022](0022-preferencias-notificacion-tabla-propia.md) | Preferencias de notificación y ubicación en una tabla propia | Aceptada | Franco Marín | — | — |
| [ADR-0023](0023-aviso-calidad-imagen.md) | Aviso no bloqueante por foto borrosa o movida | Aceptada | Agustín Díaz | — | — |
| [ADR-0024](0024-modelo-monetizacion.md) | Modelo de monetización con un plan pago y publicidad segmentada por cercanía | Aceptada | Agustín Díaz | — | — |
| [ADR-0025](0025-geocodificacion-inversa-proxy-backend.md) | Geocodificación inversa mediante un proxy en el backend con caché | Aceptada | Franco Marín | — | — |
| [ADR-0026](0026-backup-servicio-node-docker.md) | Backup de la base y de las imágenes con un servicio Node en Docker | Aceptada | Agustín Díaz | — | — |
| [ADR-0027](0027-jwt-en-localstorage-sin-cookie-httponly.md) | Mantener el JWT en localStorage y no migrarlo a una cookie httpOnly en esta entrega | Aceptada | Equipo (Matías Alvarado, PM) | — | — |
| [ADR-0028](0028-cierre-por-inactividad.md) | Cierre por inactividad con columna de actividad propia y tarea periódica en el backend | Aceptada | Franco Marín | — | — |
| [ADR-0029](0029-backend-unico-acceso-base-de-datos.md) | El backend principal es el único servicio que accede a la base de datos | Aceptada | Agustín Díaz | — | — |
| [ADR-0030](0030-baja-voluntaria-y-exportacion-de-datos.md) | Baja voluntaria de cuenta y exportación de datos | Aceptada | Equipo (Matías Alvarado, PM) | — | — |
| [ADR-0031](0031-demo-local-docker-compose.md) | Demo local con Docker Compose y una imagen por servicio | Aceptada | Matías Alvarado | — | — |
| [ADR-0032](0032-busqueda-exacta-matching.md) | Búsqueda exacta de candidatos en el matching por similitud | Aceptada | Gabriel Valdivieso | — | — |
| [ADR-0033](0033-seed-demo-con-ia-real.md) | Seed de demo versionado que publica los reportes a través del Backend IA real | Aceptada | Matías Alvarado | — | — |
| [ADR-0034](0034-cola-redis-pipeline-ia.md) | Cola Redis con BullMQ para el pipeline IA de los reportes | Aceptada | Gabriel Valdivieso | — | — |
| [ADR-0035](0035-herramientas-pruebas-de-performance.md) | Herramientas de las pruebas de performance con k6, Lighthouse CI y un muestreador propio | Aceptada | Franco Marín | — | — |
| [ADR-0036](0036-detector-dfine-n.md) | D-FINE-N como detector de animales, en reemplazo de YOLOv8n | Aceptada | Matías Alvarado | — | — |
| [ADR-0037](0037-hash-contrasenas-bcrypt-nativo.md) | Hash de contraseñas con bcrypt nativo, en reemplazo de bcryptjs | Pendiente | Matías Alvarado | — | — |
| [ADR-0038](0038-fotos-achicadas-y-borrado.md) | Fotos sin ubicación, más livianas y con borrado definitivo | Aceptada | Matías Alvarado | — | — |

## Pendientes

- C12 (pipeline de IA para matching) y C15 (moderación de imágenes): sin archivo todavía; se escriben con los resultados del benchmark de `backend-ia/benchmarks/`.
- ADR-0014 (parámetros del matching): el texto está aprobado, pero pasa a `Aceptada` cuando enlace el resultado de calibración del umbral en `backend-ia/benchmarks/results/` y `backend-ia/benchmarks/README.md`.
