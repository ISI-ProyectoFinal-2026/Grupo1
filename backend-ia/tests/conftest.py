"""Setup de la sesión de tests.

`app.ml.pipeline` carga D-FINE y DINOv2 a nivel de módulo, así que hay que
parchear los constructores ANTES de que cualquier test importe ese módulo —
si no, los tests intentarían descargar cientos de MB de pesos reales en cada
corrida. pytest importa este archivo antes de colectar los test modules del
directorio, así que el parche a nivel de módulo (no dentro de un fixture)
llega a tiempo.

`app.ml.pipeline` accede a los de timm como atributos de módulo
(`timm.create_model(...)`, `timm.data.*`), no vía `from x import y`, así que
parchear el atributo acá alcanza sin importar el orden de import. Los de
transformers se parchean sobre la clase (`from_pretrained`), porque el módulo
`transformers` importa sus clases de forma diferida.
"""

from unittest.mock import MagicMock

import timm
import timm.data
import transformers

# los reales, para tests/test_pipeline_real_model.py
load_real_processor = transformers.RTDetrImageProcessor.from_pretrained
load_real_detector = transformers.DFineForObjectDetection.from_pretrained

transformers.RTDetrImageProcessor.from_pretrained = MagicMock(name="processor_from_pretrained")
transformers.DFineForObjectDetection.from_pretrained = MagicMock(name="detector_from_pretrained")

fake_dino_model = MagicMock(name="dino_model")
timm.create_model = MagicMock(name="create_model", return_value=fake_dino_model)
timm.data.resolve_data_config = MagicMock(name="resolve_data_config", return_value={})
timm.data.create_transform = MagicMock(name="create_transform")
