# bulwark-vault

A **Vault** app for [Bulwark](https://github.com/bulwarkmail/webmail): passwords, cards,
identities, secure notes and one-time codes, encrypted in the browser and stored by
[Vaultwarden](https://github.com/dani-garcia/vaultwarden).

**Status: 1.0.0, on konbi's dev server. Test data only: backups are made by hand and, until
someone copies them away, stay on the same server. Reviewed by its author only
([security review](docs/SECURITY-REVIEW.md)).** The server part
(`vault-service` and Vaultwarden) is in this repository's `stack/`. See [SPEC.md](SPEC.md) and
[CHANGELOG.md](CHANGELOG.md).

The passphrase words are the [EFF long word list](https://www.eff.org/dice)
(CC BY 3.0 US).

## Build and check

Node runs in a container on the konbi server (`node:24-bookworm-slim`).

| Command | Does |
|---|---|
| `npm install` | dependencies |
| `npm test` | encryption against a reference, items, search, passwords, one-time codes |
| `npm run package` | `bulwark-vault.zip`, the plugin |
| `npm run preview` | `bulwark-vault-preview.zip`: the screens on invented data, nothing saved |
| `sh scripts/interop/run.sh` | Bitwarden's command-line client reads what the plugin writes and the reverse, on a throwaway Vaultwarden (Docker; a few minutes) |

In this repository's `stack/`: `tests/e2e_vault.py` (the app against the real services, in a browser),
`tests/e2e_vault_moving.py` (import, files, export), `tests/run_vault_shared.sh` (shared
vaults, two people; with `e2e_vault_tour.py`, every screen in French or German),
`tests/e2e_vault_account.py` (master password, two-step sign-in),
`tests/e2e_vault_preview.py` (the screens) and `tests/check_vault_service.py` (the
services). Upgrading Vaultwarden: `scripts/upgrade-vaultwarden.sh`.

Shared vaults need `VAULT_OWNER` (a konbi mail address) in the stack's `.env`.

Needs konbi-bulwark konbi21 to stay open across a change of app; on older builds it locks.

Part of the [konbi](https://forge.konbi.cc/konbi) stack. AGPL-3.0.

Not affiliated with Bitwarden, Inc. or the Vaultwarden project.
