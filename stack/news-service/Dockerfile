FROM python:3.12-slim
# onnxruntime 1.20.1: later ones send telemetry to Microsoft.
RUN pip install --no-cache-dir fastembed==0.7.3 onnxruntime==1.20.1 defusedxml==0.7.1 ldap3==2.9.1
# The model is fetched when the image is built: nothing is asked of anyone while it runs.
ENV MODEL=sentence-transformers/paraphrase-multilingual-MiniLM-L12-v2 FASTEMBED_CACHE_PATH=/models
RUN python -c "import os; from fastembed import TextEmbedding; TextEmbedding(os.environ['MODEL'])" && mkdir /state && chown 65534 /state && chmod -R a+rX /models
ENV HF_HUB_OFFLINE=1
COPY *.py themes.json feeds.txt catalog.txt /app/
USER 65534
EXPOSE 8000 8001
HEALTHCHECK --interval=30s --timeout=5s CMD python -c "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8000/healthz', timeout=4)"
CMD ["python", "-u", "/app/service.py"]
