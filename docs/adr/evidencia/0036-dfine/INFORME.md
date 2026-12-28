# Comparación entre YOLOv8n y D-FINE-N

Evidencia del [ADR-0036](../../0036-detector-dfine-n.md). Mediciones del 26 al 28 de diciembre de 2026 en un servidor Linux de 4 núcleos sin GPU, con el código de `backend-ia` antes y después del cambio.

## Fotos

- 242 fotos de validación de COCO 2017 con un perro o un gato que ocupa al menos el 10 % de la imagen, y 107 con uno más chico.
- Las 3.984 fotos de validación de COCO 2017 sin animales anotados. Una parte se usó también para fijar el umbral (0,48) y el tamaño mínimo (0,25 %) de D-FINE-N.
- 39 fotos de 6 animales de Wikimedia Commons, para comparar fotos distintas de una misma mascota.

Las fotos no se incluyen en el repositorio. Los ejemplos de las figuras 2 y 7 son de dominio público o CC0 (ver `backend/demo-assets/manifest.json` y `backend-ia/tests/fixtures/README.md`).

## Elección del candidato

Umbral de cada candidato ajustado con 500 fotos sin animales para igualar los errores de YOLOv8n, y falsos animales contados en otras 500. Candidatos ejecutados con el código de sus autores, por lo que estos tiempos no se comparan con los de la figura 5.

![Candidatos](figuras/fig1_candidatos.png)

## Detección

| Foto | YOLOv8n | D-FINE-N | p (McNemar) |
|---|---|---|---|
| Original | 231 | 235 | 0,22 |
| 480 px | 230 | 235 | 0,12 |
| 320 px | 227 | 234 | 0,04 |
| JPEG 50 | 214 | 235 | < 0,001 |
| JPEG 30 | 150 | 229 | < 0,001 |
| 480 px y JPEG 50 | 205 | 235 | < 0,001 |
| 320 px y JPEG 50 | 166 | 229 | < 0,001 |
| 320 px y JPEG 30 | 88 | 203 | < 0,001 |

Mascotas detectadas sobre 242 fotos.

![Ejemplo](figuras/fig2_ejemplo_degradacion.png)

![Detección por degradación](figuras/fig3_deteccion_por_degradacion.png)

![Tamaño y falsos animales](figuras/fig4_tamano_y_falsos.png)

Falsos animales: 39 y 34 fotos de 3.984 (p = 0,55).

## Tiempos

Mediana de 4 rondas alternadas de 120 fotos. El análisis completo varió entre 248 y 314 ms según la ronda, más que la diferencia entre los dos detectores.

![Tiempos](figuras/fig5_tiempos.png)

## Similitud y umbrales

![Similitud](figuras/fig6_similitud.png)

Pares de mascotas distintas: 41.412. Pares de la misma mascota: 256, de solo 6 animales.

## En la aplicación

![Aplicación](figuras/fig7_aplicacion.png)

## Datos

`datos/` guarda el resultado por foto de la prueba de degradación y los tiempos por foto, en milisegundos.
