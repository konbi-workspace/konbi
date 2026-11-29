FROM python:3.12-slim
RUN pip install --no-cache-dir ldap3==2.9.1
COPY hooks.py key_routes.py connect.py immich_connect.py provision.py group_albums.py vikunja_connect.py caldav_tokens.py mail_relay.py ai_dates.py ai_drafts.py ai_sort.py ai_events.py ai_summary.py projects.py project_folders.py places.py mail_access.py mail_sorter.py mail_linker.py contact_categories.py /app/
RUN mkdir -p /state && chown 65534 /state
USER 65534
EXPOSE 8000 8003 8004
CMD ["python", "-u", "/app/hooks.py"]
