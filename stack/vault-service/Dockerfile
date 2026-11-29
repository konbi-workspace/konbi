FROM python:3.12-slim
RUN pip install --no-cache-dir ldap3==2.9.1
# gpg encrypts the backups (scripts/backup-vault.sh).
RUN apt-get update && apt-get install -y --no-install-recommends gpg gpg-agent && rm -rf /var/lib/apt/lists/*
COPY service.py /app/
RUN mkdir -p /state && chown 65534 /state
USER 65534
EXPOSE 8000 8001
HEALTHCHECK --interval=30s --timeout=5s CMD python -c "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8000/healthz', timeout=4)"
CMD ["python", "-u", "/app/service.py"]
