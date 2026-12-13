FROM python:3.12-slim
RUN pip install --no-cache-dir ldap3==2.9.1 tzdata
COPY slots.py store.py directory.py stalwart.py mail.py booking.py pages.py server.py /app/
RUN mkdir -p /state && chown 65534 /state
USER 65534
EXPOSE 8003 8005 8006
CMD ["python", "-u", "/app/server.py"]
