FROM python:3.12-slim
RUN pip install --no-cache-dir fastembed==0.7.3 defusedxml==0.7.1 onnxruntime==1.20.1
# The model is fetched when the image is built: nothing is asked of anyone while it runs.
ENV MODEL=sentence-transformers/paraphrase-multilingual-MiniLM-L12-v2 FASTEMBED_CACHE_PATH=/models
RUN python -c "import os; from fastembed import TextEmbedding; TextEmbedding(os.environ['MODEL'])" && mkdir /state && chown 65534 /state && chmod -R a+rX /models
ENV HF_HUB_OFFLINE=1
COPY news.py sources.py bridge.py themes.json feeds.txt catalog.txt /app/
USER 65534
CMD ["python", "-u", "/app/news.py"]
