# Reconocimiento de la IA con fotos achicadas

Evidencia del [ADR-0038](../../0038-fotos-achicadas-y-borrado.md). Mediciones del 30 de diciembre de 2026 en un servidor Linux de 4 núcleos sin GPU.

## Fotos

146 fotos originales de celular con la etiqueta «Animal» del conjunto [SPAQ](https://github.com/h4nwei/SPAQ), de 11.125 fotos. 46 están guardadas de costado, con la orientación indicada en sus datos ocultos.

Las fotos no se incluyen en el repositorio. El conjunto no identifica a cada animal ni tiene solo perros y gatos (hay peces y osos panda, entre otros), así que no mide el acierto entre dos fotos distintas de una misma mascota.

## Método

Cada foto pasó por el código de la aplicación que la achica, en Chromium, y después por el detector, el control de nitidez y el modelo de similitud del servicio de IA (D-FINE-N y DINOv2 ViT-B/14).

## Efecto del tamaño

Comparación con la foto original puesta derecha.

| Lado mayor | Peso medio | Peso máximo | Con animal detectado | Similitud media | Similitud mínima | Aviso de foto borrosa |
|---|---|---|---|---|---|---|
| Original | 3,36 MB | 9,91 MB | 125 | — | — | 11 |
| 1600 px | 0,32 MB | 0,73 MB | 125 | 0,976 | 0,349 | 27 |
| 2048 px | 0,49 MB | 1,31 MB | 124 | 0,990 | 0,772 | 22 |
| 2560 px | 0,72 MB | 1,88 MB | 124 | 0,990 | 0,518 | 19 |

Tabla 1. Resultados por tamaño sobre 146 fotos. Fuente: `datos/resultados.json`.

- Con 1600 px se pierde un animal detectado y aparece otro, por eso el total no cambia.
- Con 2048 px se pierde uno: un oso panda lejano, con una confianza cercana al umbral de 0,48.
- Entre los 7.626 pares de fotos distintas, con 2048 px cambian de lado 4 respecto del umbral de 0,45 y 2 respecto del de 0,63.

## Fotos guardadas de costado

El servicio de IA no lee la orientación, así que hasta ahora analizaba acostadas estas fotos. Al rehacerlas en el navegador llegan derechas. De las 46, 38 tienen un animal detectado; en 12 la similitud entre la versión acostada y la derecha es menor que 0,9, y en una más el animal solo se detecta derecha.

## Aviso de foto borrosa

Con 2048 px, 12 fotos pasan a recibir el aviso. Son animales chicos o lejanos dentro de la foto: al achicarla, el recorte pierde nitidez. El aviso no impide publicar y el umbral no se modificó.

## Tiempos

Achicar una foto tarda 234 ms (mediana). El análisis de la IA con un solo hilo baja de 0,84 s a 0,65 s (mediana).

## Datos

`datos/resultados.json` guarda, por foto, el peso, las medidas, la detección, la nitidez y la similitud de cada versión. «hoy» es la foto como se subía antes del cambio.
