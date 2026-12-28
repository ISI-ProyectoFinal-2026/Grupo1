# ADR-0036: D-FINE-N como detector de animales

- **Estado:** Aceptada
- **Responsables:** Matías Alvarado

## Decisión

El servicio de IA detecta y recorta a la mascota con D-FINE-N entrenado con COCO, en lugar de YOLOv8n. DINOv2 ViT-B/14, la dimensión del vector y los umbrales del matching de [ADR-0021](0021-modelo-embeddings-dinov2.md) no cambian.

## Motivo

- Ultralytics distribuye YOLOv8n con licencia AGPL-3.0, que obliga a publicar el código del proyecto que lo usa, o con una licencia comercial sin precio público. El código y los pesos COCO de D-FINE-N tienen licencia Apache 2.0, compatible con un PATITAS propietario.
- Con la misma cantidad de falsos positivos detecta una proporción de mascotas equivalente en fotos normales (235 contra 231 de 242) y mayor en fotos chicas y muy comprimidas (203 contra 88 de 242 a 320 px y JPEG 30).
- Los recortes son casi iguales a los anteriores, así que los umbrales de 0,45 y 0,63 se mantienen.

## Alternativas

Mantener YOLOv8n (exige publicar el código o pagar una licencia), YOLOX-Tiny, YOLOX-S y D-FINE-S.

## Consecuencias

- La detección tarda unos 50 ms más por foto en CPU (mediana de 116 ms contra 64 ms); el análisis completo queda cerca de 0,3 s con los dos detectores, muy por debajo del objetivo de 5 s.
- El modelo confundía manchas muy chicas con aves: se ignoran las detecciones que ocupan menos del 0,25 % de la foto.
- El efecto sobre pares de la misma mascota se midió con pocas fotos (39 fotos de 6 animales): hay que revisarlo con los matches que confirmen o rechacen los usuarios.

## Referencias

[Comparación YOLOv8n y D-FINE-N](evidencia/0036-dfine/INFORME.md); [Modelo D-FINE-N COCO](https://huggingface.co/ustc-community/dfine-nano-coco); [código de D-FINE](https://github.com/Peterande/D-FINE); [licencias de Ultralytics](https://www.ultralytics.com/license); [ADR-0018](0018-criterio-evolucion-tecnologica.md) (criterio de evolución tecnológica).
