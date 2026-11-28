FROM python:3.12-slim
RUN pip install --no-cache-dir websockets==17.4
COPY relay.py /app/
USER 65534
EXPOSE 8080
CMD ["python", "-u", "/app/relay.py"]
