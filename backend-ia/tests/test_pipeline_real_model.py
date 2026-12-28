"""Optional smoke test of `contains_animal` against the real D-FINE-N weights.

Skipped by default (CI mocks every model in conftest.py). Run it locally with:

    RUN_REAL_MODEL_TESTS=1 pytest tests/test_pipeline_real_model.py

The first run downloads the weights from Hugging Face. conftest.py replaces both
`from_pretrained` with a MagicMock but keeps the real ones, so this test takes
them from there and swaps them into the pipeline only for its own duration.
DINOv2 is not needed. Fixture images and their licenses: tests/fixtures/README.md.
"""

import os
from pathlib import Path

import pytest
from PIL import Image

from app.ml import pipeline
from tests.conftest import load_real_detector, load_real_processor

pytestmark = pytest.mark.skipif(
    os.environ.get("RUN_REAL_MODEL_TESTS") != "1",
    reason="set RUN_REAL_MODEL_TESTS=1 to run against the real D-FINE weights",
)

_FIXTURES = Path(__file__).parent / "fixtures"


@pytest.fixture
def real_detector(monkeypatch):
    name = pipeline._DETECTOR_MODEL_NAME
    monkeypatch.setattr(pipeline, "detector_processor", load_real_processor(name))
    monkeypatch.setattr(pipeline, "detector_model", load_real_detector(name).eval())


def _load(name: str) -> Image.Image:
    return Image.open(_FIXTURES / name).convert("RGB")


def test_real_model_detects_an_animal_in_a_dog_photo(real_detector):
    assert pipeline.contains_animal(_load("dog.jpg")) is True


def test_real_model_detects_no_animal_in_a_landscape_photo(real_detector):
    assert pipeline.contains_animal(_load("landscape.jpg")) is False
