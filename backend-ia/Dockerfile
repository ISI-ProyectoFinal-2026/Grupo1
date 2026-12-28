# imagen del Backend IA (#370)
FROM python:3.11-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    HF_HOME=/opt/hf

WORKDIR /app

# torch solo CPU (+cpu le gana a la build con CUDA de PyPI)
COPY requirements.txt ./
RUN pip install --default-timeout=120 --extra-index-url https://download.pytorch.org/whl/cpu -r requirements.txt

# pesos en la imagen: mismos nombres que app/ml/pipeline.py
# HF_HUB_DISABLE_XET: descarga HTTP simple, sin el cliente xet
RUN HF_HUB_DISABLE_XET=1 python -c "import timm, transformers; transformers.RTDetrImageProcessor.from_pretrained('ustc-community/dfine-nano-coco'); transformers.DFineForObjectDetection.from_pretrained('ustc-community/dfine-nano-coco'); timm.create_model('vit_base_patch14_dinov2.lvd142m', pretrained=True)"

COPY app ./app

# sin red en el arranque
ENV HF_HUB_OFFLINE=1 \
    TRANSFORMERS_OFFLINE=1

RUN useradd --create-home --uid 1000 app \
    && chown -R app /app
USER app

EXPOSE 8000
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000"]
