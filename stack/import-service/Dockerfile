# imapsync (NOLIMIT Public License) with Python beside it, for service.py.
FROM gilleslamiral/imapsync@sha256:ece980cb0fd2806369975d2989a3e8d9fbf28d632cdd45a05961a1e511612ed5
USER root
RUN apt-get update && apt-get install -y --no-install-recommends python3 python3-ldap3 python3-cryptography \
    && rm -rf /var/lib/apt/lists/*
COPY service.py notify.py /app/
RUN mkdir -p /state && chown 65534 /state && chmod 700 /state
USER 65534
EXPOSE 8000 8001
HEALTHCHECK --interval=30s --timeout=5s CMD python3 -c "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8000/healthz', timeout=4)"
ENTRYPOINT []
CMD ["python3", "-u", "/app/service.py"]
