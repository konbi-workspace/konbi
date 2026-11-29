# Security review before 1.0

2026-11-29, of `bulwark-vault` 0.5.0 and konbi/infra's `vault-service`.

**Who and how:** a reading of the code by the assistant that wrote it, against SPEC 7 and
13, with Vaultwarden 1.37.5's source for what the server does. It is **not an independent
audit**, and none has been made (SPEC 18, question 8). A reviewer who didn't write the
code may well find more.

**Read:** `src/crypto/` whole, `src/api/`, `src/lib/`, the screens that show, copy, import,
export or open things, `vault-service/service.py` whole, the vault's lines of the stack's
configuration.

## Found and fixed (in 1.0.0)

| | Weight | Finding | Fix |
|---|---|---|---|
| 1 | medium | A lock arriving while a vault was being downloaded and decrypted could leave keys and decrypted items in memory behind the locked screen | Every lock starts a new count; nothing started before it is kept (`test/session.test.js`) |
| 2 | medium | The service took the part before `@` of the signed-in address as the person's konbi name. After an address change that name is nobody's (the person lost access) or someone else's (the key was for their account, though their master password was still needed) | A name with `@` is looked up as a member's address, and refused if it is nobody's |
| 3 | low | Items marked "ask for the master password again" (kept by imports) were shown without asking | The item is drawn only after the master password |
| 4 | low | The service checked a parsed copy of an account change or sign-in and forwarded the original, which the server could have read differently | What was checked is what is sent |
| 5 | low | A library's error, or a malformed request, could put a session token or a file's short-lived token in the service's log; refusals quoted parsing errors | Only the service's own messages are logged or answered |
| 6 | low | No upper limit on derivation rounds: a server could freeze the browser instead of letting a vault open | More than 10,000,000 rounds is refused |

Decided earlier, while shared vaults were built: one's own public key is worked out from the
private key, never taken from the server; confirming a person encrypts to the very public
key whose phrase was compared; a shared vault takes no item before it has two owners.

## What stays, knowingly

- **A broken-into webmail** can capture the master password at the next unlock (SPEC 13).
  This is the largest risk and is not reducible inside a web page.
- **A hostile server and shared vaults:** shared vault keys are not signed. A server that
  an attacker controls could hand a member a key of its choosing and read what is put in
  afterwards; the items already there would turn unreadable, which shows. It could also
  move encrypted values between fields, withhold changes or bring back old ones. These are
  properties of the Bitwarden format.
- **No key rotation.** Removing a person from a shared vault, or changing a master
  password, doesn't change the key underneath. Someone who already has the old protected
  key and the old password could decrypt later data if they also obtained it. After a leak,
  change the passwords stored, not only the master password.
- **Who is asking** is what the webmail says. Someone holding a person's konbi sign-in can
  try master passwords (10 a minute, per person) or create a vault for a person who has
  none; they can't read, change or delete an existing one.
- **A konbi name given to a new person** later would be tied to the previous holder's
  (still encrypted) vault. Delete the vault when a person is removed
  (`scripts/delete-vault.py`).
- **"Don't ask on this browser"** keeps a token in the browser's storage that skips the
  second step there for 30 days; the master password is still needed. Changing the master
  password or turning two-step sign-in off ends it.
- **Two-step sign-in guards the server's door only.** A copy of the database is protected
  by the master password alone.
- **Memory:** an unlocked page holds decrypted values; JavaScript text can't be wiped.
- **Clipboard:** replaced after 30 seconds only when the browser allows.
- **Argon2id** is not offered (SPEC 15, P5): accounts use PBKDF2.
- **Backups** are made by hand and stay on the same server until someone copies them off,
  with the passphrase kept elsewhere. Until then: test data only.
