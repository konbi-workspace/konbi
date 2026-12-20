FROM python:3.12-slim
# gnupg: the backup encrypts Chat's secrets and this service's state (scripts/backup-chat.sh).
RUN apt-get update && apt-get install -y --no-install-recommends gnupg && rm -rf /var/lib/apt/lists/* \
 && pip install --no-cache-dir ldap3==2.9.1
COPY chatto.py directory.py accounts.py meet.py tagged.py memos.py signals.py server.py /app/
RUN mkdir -p /state && chown 65534 /state
USER 65534
EXPOSE 8003 8005
CMD ["python", "-u", "/app/server.py"]
