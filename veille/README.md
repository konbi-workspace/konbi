# Security watch and audit

Every Monday at 06:00 (Paris) the build server mails a report: for each server what to fix and what
changed (ports, SSH keys, shell accounts), then the week's news that concerns the stack (CISA known
exploited vulnerabilities, CERT-FR, releases of each part). No AI runs; nothing is changed anywhere.

- `audit.py`: on each server, `/usr/local/sbin/konbi-audit`, reads only, prints JSON.
- `report.py`: on the build server; `--print` shows the report without mailing it.
- Each server accepts the watch's key for that one command and nothing else (`restrict,command=`).
- `~/.config/konbi/veille.json` (not in git): the hosts (ssh arguments) and the mail command.

Install: `sh install.sh name=user@address …` from the build server, which must already have an SSH
way in to each (`ADMIN_SSH_name="ssh …"`). Stop: `systemctl --user disable --now konbi-veille.timer`.
Tests: `python3 -m unittest` in this folder.
