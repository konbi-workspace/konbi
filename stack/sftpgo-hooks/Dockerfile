FROM python:3.12-slim
RUN pip install --no-cache-dir ldap3==2.9.1 "psycopg[binary]==3.2.13"   # psycopg: penpot_sync.py, Penpot's database
# Ghostscript (AGPL-3.0, Debian's package): only the pdf-shrink container runs it (shrink_engine.py).
RUN apt-get update && apt-get install -y --no-install-recommends ghostscript openssh-client && rm -rf /var/lib/apt/lists/*
COPY notes.py brand.py shares.py hooks.py key_routes.py connect.py immich_connect.py provision.py group_albums.py drive_service.py places.py admin_keys.py admin_quota.py admin_mfa.py admin_mail.py admin_files.py admin_services.py admin_games.py admin_signup.py admin_service.py admin_groups.py admin_lldap.py admin_store.py directory.py shrink.py shrink_engine.py mounts.py search.py usage.py devsync.py tags.py bullets.py penpot_sync.py /app/
RUN mkdir -p /state /admin-state && chown 65534 /state /admin-state
USER 65534
EXPOSE 8000 8003 8004 8005 8006 8007
CMD ["python", "-u", "/app/hooks.py"]
