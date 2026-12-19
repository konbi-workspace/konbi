#!/bin/sh
# From the build server: sh install.sh mail=debian@<address> forge=root@<address>
# ADMIN_SSH_mail="ssh serveur" (and so on) is the way in used to install; the watch then has its
# own key, which each server ties to the one command that reads.
set -eu
here=$(cd "$(dirname "$0")" && pwd)
key="$HOME/.ssh/konbi_audit"
[ -f "$key" ] || ssh-keygen -q -t ed25519 -N '' -C konbi-veille -f "$key"
pub=$(cat "$key.pub")

sudo install -m 755 -o root -g root "$here/audit.py" /usr/local/sbin/konbi-audit      # this machine
hosts='"dev": null'
for pair in "$@"; do
  name=${pair%%=*}; to=${pair#*=}; user=${to%@*}
  eval "admin=\${ADMIN_SSH_$name}"
  run=/usr/local/sbin/konbi-audit
  [ "$user" = root ] || run="sudo -n $run"
  $admin "cat > /tmp/konbi-audit.$$ && sudo install -m 755 -o root -g root /tmp/konbi-audit.$$ /usr/local/sbin/konbi-audit && rm /tmp/konbi-audit.$$" < "$here/audit.py"
  $admin "mkdir -p ~/.ssh && sed -i '/ konbi-veille\$/d' ~/.ssh/authorized_keys && echo 'restrict,command=\"$run\" $pub' >> ~/.ssh/authorized_keys"
  hosts="$hosts, \"$name\": [\"-F\", \"none\", \"-i\", \"$key\", \"-o\", \"IdentitiesOnly=yes\", \"$to\"]"
done

mkdir -p "$HOME/.config/konbi" "$HOME/.local/share/konbi-veille" "$HOME/.config/systemd/user"
[ -n "${MAIL_COMMAND:-}" ] || MAIL_COMMAND="\"python3\", \"-I\", \"$HOME/.claude/skills/konbi/claude-mail.py\""
printf '{"hosts": {%s}, "mail": [%s]}\n' "$hosts" "$MAIL_COMMAND" > "$HOME/.config/konbi/veille.json"
cp "$here/report.py" "$HOME/.local/share/konbi-veille/"
cp "$here/konbi-veille.service" "$here/konbi-veille.timer" "$HOME/.config/systemd/user/"
systemctl --user daemon-reload
systemctl --user enable --now konbi-veille.timer
