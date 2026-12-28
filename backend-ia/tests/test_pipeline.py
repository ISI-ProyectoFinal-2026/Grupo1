"""Tests de app.ml.pipeline — detección (D-FINE) + embedding (DINOv2).

Los constructores reales de D-FINE/DINOv2 están parcheados en
tests/conftest.py antes de importar este módulo, así que los modelos y
sus transformaciones en `pipeline` son mocks: cada test configura el resultado
que el modelo "real" habría devuelto.
"""

import pytest
import torch
from PIL import Image

from app.ml import pipeline


def _detections(names: dict[int, str], *found: tuple[int, float, tuple[int, int, int, int]]) -> None:
    """Make the detector return `found`, as (class id, confidence, xyxy)."""
    pipeline.detector_model.config.id2label = names
    pipeline.detector_processor.post_process_object_detection.return_value = [
        {
            "scores": torch.tensor([conf for _, conf, _ in found]),
            "labels": torch.tensor([cls_id for cls_id, _, _ in found], dtype=torch.int64),
            "boxes": torch.tensor([xyxy for _, _, xyxy in found], dtype=torch.float32).reshape(-1, 4),
        }
    ]


def _image(width: int = 100, height: int = 100) -> Image.Image:
    return Image.new("RGB", (width, height))


def test_detect_and_crop_detecta_perro():
    _detections({16: "dog"}, (16, 0.9, (10, 10, 50, 50)))

    crop = pipeline.detect_and_crop(_image())

    assert crop is not None
    assert crop.size == (40, 40)


def test_detect_and_crop_detecta_gato():
    _detections({15: "cat"}, (15, 0.8, (0, 0, 20, 30)))

    crop = pipeline.detect_and_crop(_image())

    assert crop is not None
    assert crop.size == (20, 30)


# Same criterion as contains_animal (the upload screening): a bird accepted when
# uploading must not end up rejected by the async moderation (PR #195 review).
def test_detect_and_crop_acepta_cualquier_animal():
    _detections({14: "bird"}, (14, 0.7, (5, 5, 25, 35)))

    crop = pipeline.detect_and_crop(_image())

    assert crop is not None
    assert crop.size == (20, 30)


def test_detect_and_crop_sin_mascota_devuelve_none():
    _detections({0: "person"}, (0, 0.95, (0, 0, 20, 30)))

    crop = pipeline.detect_and_crop(_image())

    assert crop is None


def test_detect_and_crop_sin_detecciones_devuelve_none():
    _detections({})

    crop = pipeline.detect_and_crop(_image())

    assert crop is None


# Real case (report 3583): another dog peeking in at the edge was detected as
# "sheep" 0.61, the pet in the foreground as "dog" 0.37. Picking by confidence
# alone embedded a strip of fur and grass instead of the reported pet.
def test_detect_and_crop_no_elige_un_animal_chico_del_borde_sobre_el_principal():
    _detections({16: "dog", 18: "sheep"}, (18, 0.61, (0, 17, 22, 43)), (16, 0.37, (6, 4, 89, 87)))

    crop = pipeline.detect_and_crop(_image())

    assert crop is not None
    assert crop.size == (83, 83)


def test_detect_and_crop_elige_la_deteccion_de_mayor_confianza():
    _detections({15: "cat", 16: "dog"}, (15, 0.4, (0, 0, 10, 10)), (16, 0.9, (5, 5, 25, 25)))

    crop = pipeline.detect_and_crop(_image())

    assert crop is not None
    assert crop.size == (20, 20)


def test_generate_embedding_devuelve_768_floats_normalizado():
    pipeline.dino_transform = lambda image: torch.rand(3, 224, 224)
    pipeline.dino_model = lambda tensor: torch.rand(1, 768)

    embedding = pipeline.generate_embedding(_image())

    assert isinstance(embedding, list)
    assert len(embedding) == 768
    assert pipeline.EMBEDDING_DIM == 768
    assert all(isinstance(v, float) for v in embedding)

    norm = sum(v * v for v in embedding) ** 0.5
    assert norm == pytest.approx(1.0, abs=1e-4)


# DINOv2's transform resizes the short side and CENTER-CROPS to a square: on an
# elongated crop (a sitting dog, a dog lying sideways) that cut the head off.
# Padding to a square first keeps the whole animal in view.
def test_generate_embedding_rellena_a_cuadrado_sin_recortar_al_animal():
    received = []

    def spy_transform(image):
        received.append(image)
        return torch.rand(3, 224, 224)

    pipeline.dino_transform = spy_transform
    pipeline.dino_model = lambda tensor: torch.rand(1, 768)
    tall = Image.new("RGB", (40, 100), (255, 0, 0))

    pipeline.generate_embedding(tall)

    padded = received[0]
    assert padded.size == (100, 100)
    # The original content is centred and intact; the padding is neutral grey.
    assert padded.getpixel((50, 50)) == (255, 0, 0)
    assert padded.getpixel((30, 0)) == (255, 0, 0)
    assert padded.getpixel((69, 99)) == (255, 0, 0)
    assert padded.getpixel((0, 50)) == pipeline.PAD_COLOR
    assert padded.getpixel((99, 50)) == pipeline.PAD_COLOR


def test_detect_and_crop_recorta_dentro_de_la_foto():
    _detections({16: "dog"}, (16, 0.9, (-5, -3, 60, 104)))

    crop = pipeline.detect_and_crop(_image())

    assert crop is not None
    assert crop.size == (60, 100)


# Real case (tests/fixtures/landscape.jpg): stones in a lake detected as "bird" 0.60.
def test_detect_and_crop_ignora_motas_de_la_foto():
    _detections({14: "bird"}, (14, 0.6, (50, 50, 54, 54)))

    assert pipeline.detect_and_crop(_image()) is None
    assert pipeline.contains_animal(_image()) is False


def test_el_detector_recibe_el_umbral_y_el_tamano_alto_por_ancho():
    _detections({})

    pipeline.detect_and_crop(_image(width=80, height=40))

    kwargs = pipeline.detector_processor.post_process_object_detection.call_args.kwargs
    assert kwargs == {"threshold": pipeline.DETECTION_THRESHOLD, "target_sizes": [(40, 80)]}


# --- contains_animal: any COCO animal class, not only cats/dogs -------------


def test_contains_animal_true_for_dog():
    _detections({16: "dog"}, (16, 0.9, (10, 10, 50, 50)))

    assert pipeline.contains_animal(_image()) is True


@pytest.mark.parametrize(
    ("cls_id", "label"),
    [(14, "bird"), (15, "cat"), (17, "horse"), (20, "elephant"), (23, "giraffe")],
)
def test_contains_animal_true_for_any_coco_animal(cls_id, label):
    _detections({cls_id: label}, (cls_id, 0.7, (0, 0, 10, 10)))

    assert pipeline.contains_animal(_image()) is True


def test_contains_animal_false_when_only_non_animals_are_detected():
    _detections({0: "person", 2: "car"}, (0, 0.95, (0, 0, 20, 30)), (2, 0.9, (5, 5, 40, 40)))

    assert pipeline.contains_animal(_image()) is False


def test_contains_animal_false_without_detections():
    _detections({})

    assert pipeline.contains_animal(_image()) is False


# DINOv2 is pretrained at 518px, but at 224px the identity benchmark is the
# same (AUC 0.984 vs 0.985) and the embedding is 6x faster (0.30s vs 1.8s).
def test_dino_corre_a_224px():
    create_kwargs = pipeline.timm.create_model.call_args.kwargs
    data_config_args = pipeline.timm.data.resolve_data_config.call_args.args

    assert pipeline.DINO_INPUT_SIZE == 224
    assert create_kwargs["img_size"] == 224
    assert data_config_args[0] == {"input_size": (3, 224, 224)}
