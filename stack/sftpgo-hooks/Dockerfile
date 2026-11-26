FROM python:3.12-slim
RUN pip install --no-cache-dir ldap3==2.9.1
COPY hooks.py /app/hooks.py
USER 65534
EXPOSE 8000
CMD ["python", "-u", "/app/hooks.py"]
