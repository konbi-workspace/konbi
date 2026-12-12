# The translation models (OPUS-MT, University of Helsinki; FuguMT for Japanese, by S. Takahashi,
# CC BY-SA 4.0), converted once for CTranslate2:
# what converts them (torch) stays out of the service's image.
FROM python:3.12-slim AS translation
RUN pip install --no-cache-dir --index-url https://download.pytorch.org/whl/cpu torch==2.6.0 \
 && pip install --no-cache-dir ctranslate2==4.6.0 transformers==4.49.0 sentencepiece==0.2.0
RUN for p in en-fr fr-en en-de de-en fr-de de-fr; do \
      ct2-transformers-converter --model Helsinki-NLP/opus-mt-$p --output_dir /mt/$p --quantization int8 --copy_files source.spm target.spm || exit 1; \
      rm -rf /root/.cache/huggingface; done
RUN for p in en-ja:fbb91252110cf97d90291eb808629ab0b10f7928 ja-en:f7ce11286e1fb7a8e1f1692ff3ab68c0f9c3aecb; do \
      ct2-transformers-converter --model staka/fugumt-${p%:*} --revision ${p#*:} --output_dir /mt/${p%:*} --quantization int8 --copy_files source.spm target.spm || exit 1; \
      rm -rf /root/.cache/huggingface; done

FROM python:3.12-slim
# onnxruntime 1.20.1: later ones send telemetry to Microsoft.
RUN pip install --no-cache-dir fastembed==0.7.3 onnxruntime==1.20.1 defusedxml==0.7.1 google-re2==1.1.20240702 ldap3==2.9.1 ctranslate2==4.6.0 sentencepiece==0.2.0
COPY --from=translation /mt /mt
# The model is fetched when the image is built: nothing is asked of anyone while it runs.
ENV MODEL=sentence-transformers/paraphrase-multilingual-MiniLM-L12-v2 FASTEMBED_CACHE_PATH=/models
RUN python -c "import os; from fastembed import TextEmbedding; TextEmbedding(os.environ['MODEL'])" && mkdir /state && chown 65534 /state && chmod -R a+rX /models
ENV HF_HUB_OFFLINE=1
COPY *.py themes.json feeds.txt catalog.txt directory.txt podcasts-directory.txt noise.txt /app/
USER 65534
EXPOSE 8000 8001
HEALTHCHECK --interval=30s --timeout=5s CMD python -c "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8000/healthz', timeout=4)"
CMD ["python", "-u", "/app/service.py"]
