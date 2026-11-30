#!/bin/sh
# End-to-end checks against the running stack: mail delivery, WebDAV, the one sign-in.
set -u
cd "$(dirname "$0")/.."
. ./.env
D=$BASE_DOMAIN; PW=$TEST_USER_PASSWORD; fail=0
check() { if [ "$2" = "$3" ]; then echo "ok   $1"; else echo "FAIL $1 (got $2, want $3)"; fail=1; fi; }

check "stalwart: LLDAP password login" "$(curl -s -o /dev/null -w '%{http_code}' -u "alice:$PW" https://stalwart.$D/jmap/session)" 200
check "stalwart: wrong password refused" "$(curl -s -o /dev/null -w '%{http_code}' -u "alice:x" https://stalwart.$D/jmap/session)" 401
check "stalwart: file storage disabled" "$(curl -s -u "alice:$PW" -H 'Content-Type: application/json' https://stalwart.$D/jmap/ -d '{"using":["urn:ietf:params:jmap:core","urn:ietf:params:jmap:filenode"],"methodCalls":[["FileNode/query",{"accountId":"c"},"a"]]}' | grep -o forbidden | head -1)" forbidden
python3 -I - "$PW" <<'PY' || fail=1
import smtplib, ssl, sys
from email.message import EmailMessage
ctx = ssl.create_default_context(); ctx.check_hostname = False; ctx.verify_mode = ssl.CERT_NONE
want = {"bob@konbi.test": True, "contact@konbi.test": True, "konbi@konbi.test": True, "team@konbi.test": False, "nobody@konbi.test": False}
bad = 0
for to, accept in want.items():
    m = EmailMessage(); m["From"] = "alice@konbi.test"; m["To"] = to; m["Subject"] = "test.sh"; m.set_content("x")
    try:
        with smtplib.SMTP_SSL("127.0.0.1", 465, context=ctx, timeout=20) as s:
            s.login("alice", sys.argv[1]); s.send_message(m); got = True
    except smtplib.SMTPRecipientsRefused: got = False
    print(("ok  " if got == accept else "FAIL"), f" smtp: {to} {'accepted' if got else 'refused'}"); bad |= got != accept
sys.exit(bad)
PY
check "webdav: alice uploads hello.txt" "$(echo hello | curl -s -o /dev/null -w '%{http_code}' -u "alice:$PW" -T - https://dav.$D/hello.txt)" 201
check "webdav: alice (files)" "$(curl -s -o /dev/null -w '%{http_code}' -u "alice:$PW" -X PROPFIND https://dav.$D/)" 207
check "webdav: bob (not in files)" "$(curl -s -o /dev/null -w '%{http_code}' -u "bob:$PW" -X PROPFIND https://dav.$D/)" 401
check "ldap UI behind Authelia" "$(curl -s -o /dev/null -w '%{redirect_url}' https://ldap.$D/ | cut -d/ -f3)" "auth.$D"
check "no connect route on files" "$(curl -s -o /dev/null -w '%{http_code}' -X POST https://files.$D/konbi-connect/flow)" 404
check "no connect route on photos" "$(curl -s -o /dev/null -w '%{http_code}' -X POST https://photos.$D/konbi-connect/flow)" 404
check "konbi service healthy" "$(docker inspect --format '{{.State.Health.Status}}' "$(docker compose ps -q sftpgo-hooks)")" healthy
check "files web client sends to Drive" "$(curl -s -o /dev/null -w '%{redirect_url}' https://files.$D/web/client/login)" "https://mail.$D/apps/drive/files"
check "photos start page sends to Photos" "$(curl -s -o /dev/null -w '%{redirect_url}' https://photos.$D/)" "https://mail.$D/apps/photos"
check "webmail sign-in needs Authelia" "$(curl -s -o /dev/null -w '%{http_code}' -X POST -H 'Content-Type: application/json' -H 'Remote-User: alice' -H "Remote-Email: alice@$MAIL_DOMAIN" -d '{}' https://mail.$D/api/auth/konbi)" 401
check "sftpgo admin behind Authelia" "$(curl -s -o /dev/null -w '%{redirect_url}' https://files.$D/web/admin/login | cut -d/ -f3)" "auth.$D"

echo "browser tests..."
for t in "e2e_login.py alice" "e2e_plugin.py alice" "e2e_m2.py alice" "e2e_page.py alice" "e2e_share.py alice" "e2e_request.py alice" "e2e_docs.py alice" "e2e_pdf.py alice" "e2e_tree.py alice" "e2e_move.py alice" "e2e_zip.py alice" "e2e_draw.py alice" "e2e_sheet.py alice" "e2e_view.py alice" "e2e_image.py alice" "e2e_photos.py alice" "e2e_photos_app.py alice" "e2e_photos_mail.py alice" "e2e_photos_access.py bob" "e2e_photos_upload_menu.py alice" "e2e_tasks.py alice" "e2e_tasks_from_email.py alice" "e2e_tasks_caldav.py alice" "e2e_calendar_no_tasks.py alice" "e2e_ai_sorting.py alice" "e2e_ai_event.py alice" "e2e_projects.py alice" "e2e_projects_screens.py alice" "e2e_project_folders.py alice" "e2e_projects_grid.py alice" "e2e_app_urls.py alice"; do
  set -- $t
  docker run --rm --network konbi_default -e E2E_USER=$2 -e BASE_DOMAIN="$D" -e TEST_USER_PASSWORD="$PW" \
    -e LLDAP_PROJECTS_PASSWORD="$LLDAP_PROJECTS_PASSWORD" \
    -v "$PWD/tests:/tests:ro" -v /tmp:/out mcr.microsoft.com/playwright/python:v1.55.0-noble \
    sh -c "pip -q install playwright==1.55.0 >/dev/null 2>&1; python /tests/$1" 2>/dev/null > /tmp/e2e.out
  rc=$?   # a crash after a True line must still fail
  last=$(grep -v "^NET\|^CONSOLE" /tmp/e2e.out | tail -1)
  case "$rc:$last" in 0:*True) echo "ok   browser $1: $last";; *) echo "FAIL browser $1 (exit $rc): $last"; fail=1;; esac
done
# Tasks updates: alice gives bob a task first (through the API), then bob checks.
docker compose cp tests/prepare_tasks_updates.py sftpgo-hooks:/tmp/prep.py >/dev/null 2>&1
T=$(docker compose exec -T sftpgo-hooks python3 -I /tmp/prep.py | tail -1)
docker run --rm --network konbi_default -e E2E_USER=bob -e TASK_TITLE="$T" -e BASE_DOMAIN="$D" -e TEST_USER_PASSWORD="$PW" \
  -v "$PWD/tests:/tests:ro" -v /tmp:/out mcr.microsoft.com/playwright/python:v1.55.0-noble \
  sh -c "pip -q install playwright==1.55.0 >/dev/null 2>&1; python /tests/e2e_tasks_updates.py" 2>/dev/null > /tmp/e2e.out
rc=$?; last=$(grep -v "^NET\|^CONSOLE" /tmp/e2e.out | tail -1)
case "$rc:$last" in 0:*True) echo "ok   browser e2e_tasks_updates.py: $last";; *) echo "FAIL browser e2e_tasks_updates.py (exit $rc): $last"; fail=1;; esac
# Tasks emails, opt-out per person: bob turns them off, the next task email to him is
# dropped by the relay; on again, it is sent.
pref() { docker run --rm --network konbi_default -e E2E_USER=bob -e EMAIL=$1 -e BASE_DOMAIN="$D" -e TEST_USER_PASSWORD="$PW" \
  -v "$PWD/tests:/tests:ro" mcr.microsoft.com/playwright/python:v1.55.0-noble \
  sh -c "pip -q install playwright==1.55.0 >/dev/null 2>&1; python /tests/e2e_tasks_email_pref.py" 2>/dev/null | grep -q "ok: True"; }
mailed() { docker compose exec -T sftpgo-hooks python3 -I /tmp/prep.py >/dev/null; sleep 70
  docker compose logs --since 75s sftpgo-hooks 2>&1 | grep -oE "relay: (dropped|sent to [0-9]+)" | tail -1; }
pref off && r_off=$(mailed); pref on && r_on=$(mailed)
case "$r_off|$r_on" in "relay: dropped|relay: sent to"*) echo "ok   tasks emails opt-out: off dropped, on sent";;
  *) echo "FAIL tasks emails opt-out: off '$r_off', on '$r_on'"; fail=1;; esac
exit $fail
