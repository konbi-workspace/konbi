FROM python:3.12-slim
RUN pip install --no-cache-dir ldap3==2.9.1 paramiko==3.5.1
COPY service.py export.py notify.py signature.py brand.py chatsignal.py /app/
RUN mkdir -p /state /people && chown 65534 /state /people && chmod 700 /people
USER 65534
EXPOSE 8000 8001
HEALTHCHECK --interval=30s --timeout=5s CMD python -c "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8000/healthz', timeout=4)"
CMD ["python", "-u", "/app/service.py"]
