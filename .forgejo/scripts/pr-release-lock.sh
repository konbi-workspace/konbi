#!/bin/sh
# Ouvre la pull request qui fait passer les serveurs à konbi-dns <version> : le digest dans stack/release.lock,
# la version dans stack/scripts/dns.sh. Ne fusionne rien : c'est à un humain de dire oui.
# Usage (dans un clone de main) : .forgejo/scripts/pr-release-lock.sh 0.2.1   [DRY_RUN=1 : montre le diff et s'arrête]
set -eu
version=$1
echo "$version" | grep -Eqx '[0-9]+\.[0-9]+\.[0-9]+' || { echo "La version doit ressembler à 1.2.3"; exit 1; }
forge=https://forge.konbi.cc
repo=${GITHUB_REPOSITORY:-konbi/konbi}

# Le digest est lu sur le registre, sans compte : exactement ce qu'un serveur téléchargera.
pull=$(curl -fsS "$forge/v2/token?service=container_registry&scope=repository:konbi/konbi-dns:pull" | jq -r .token)
digest=$(curl -fsSI -H "Authorization: Bearer $pull" \
  -H 'Accept: application/vnd.oci.image.index.v1+json,application/vnd.oci.image.manifest.v1+json,application/vnd.docker.distribution.manifest.list.v2+json,application/vnd.docker.distribution.manifest.v2+json' \
  "$forge/v2/konbi/konbi-dns/manifests/$version" | tr -d '\r' | sed -n 's/^[Dd]ocker-[Cc]ontent-[Dd]igest: *//p')
echo "$digest" | grep -Eqx 'sha256:[0-9a-f]{64}' || { echo "konbi-dns:$version : pas de digest sur forge, est-elle publiée ?"; exit 1; }

current=$(sed -n 's/^IMAGE=konbi-dns://p' stack/scripts/dns.sh)
[ -n "$current" ] || { echo "IMAGE= introuvable dans dns.sh"; exit 1; }
[ "$(grep -c '^image konbi-dns:' stack/release.lock)" = 1 ] || { echo "release.lock devrait avoir une seule ligne konbi-dns"; exit 1; }
if grep -qx "image konbi-dns:$version $digest" stack/release.lock && [ "$current" = "$version" ]; then
  echo "main propose déjà konbi-dns $version : rien à faire"; exit 0
fi
newest=$(printf '%s\n%s\n' "$current" "$version" | sort -t. -k1,1n -k2,2n -k3,3n | tail -1)
[ "$newest" = "$version" ] || { echo "main est déjà en $current, plus récent que $version : pas de retour en arrière automatique"; exit 1; }

sed -i "s|^image konbi-dns:.*|image konbi-dns:$version $digest|" stack/release.lock
sed -i "s|^IMAGE=konbi-dns:.*|IMAGE=konbi-dns:$version|" stack/scripts/dns.sh
git diff
[ -z "${DRY_RUN:-}" ] || exit 0

[ -n "${PR_TOKEN:-}" ] || { echo "Il manque le secret PR_TOKEN (Paramètres du dépôt > Actions > Secrets)"; exit 1; }
auth() { printf 'header = "Authorization: token %s"\n' "$PR_TOKEN"; }
who=$(auth | curl -fsS -K - "$forge/api/v1/user" | jq -r .login) || who=
[ -n "$who" ] && [ "$who" != null ] || who=claude
branch=release/konbi-dns-$version
if git ls-remote --exit-code --heads origin "$branch" >/dev/null; then
  echo "La branche $branch existe déjà : regarde sa pull request (ou supprime la branche pour recommencer)"; exit 0
fi
git switch -qc "$branch"
git -c user.name="CI konbi" -c user.email="ci@konbi.invalid" commit -qam "release.lock: konbi-dns $version"
basic=$(printf '%s:%s' "$who" "$PR_TOKEN" | base64 | tr -d '\n')
GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0="http.$forge/.extraHeader" GIT_CONFIG_VALUE_0="Authorization: Basic $basic" \
  git push -q origin "$branch"

body="La CI a publié \`konbi-dns:$version\` sur forge. Les serveurs installent encore la $current.

- **Fusionner** : les serveurs prendront la $version à leur prochaine mise à jour.
- **Fermer** : rien ne change, ils restent en $current.

Digest : \`$digest\`"
url=$(jq -n --arg t "konbi-dns $version est prête" --arg h "$branch" --arg b "$body" '{title:$t, head:$h, base:"main", body:$b}' |
  { auth > /tmp/curl-auth; curl -fsS -K /tmp/curl-auth -H 'Content-Type: application/json' --data-binary @- "$forge/api/v1/repos/$repo/pulls"; } | jq -r .html_url)
rm -f /tmp/curl-auth
echo "Pull request ouverte : $url"
