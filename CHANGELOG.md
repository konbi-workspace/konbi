# Changelog

## 0.4.0

- SFTPGo page in the app bar (/apps/sftpgo/files/...): browse with clean URLs
  (Back, Forward, reload and bookmarks work), upload by button or drop, new
  folder, rename and delete, download, attach to a new message, open in SFTPGo.

## 0.3.0

- Attach > From SFTPGo: pick files in a folder browser (filter, last folder
  remembered) and attach copies, up to 24 MB each.
- Save to SFTPGo on attachments, and Save message to SFTPGo (as .eml), into a
  folder you pick or create; names never overwrite.
- Fix: plugin hooks get the api from activate(), as the host calls them with
  the payload only.

## 0.2.0

- One-click connect: approve access on a page next to SFTPGo (behind Authelia)
  instead of pasting a key; Bulwark and the page show the same code. The key goes
  straight to Bulwark's credential store. Disconnect deletes it in SFTPGo.
- "Use an API key" stays for servers without the connect service (admin setting
  **Connect by signing in**).
- Settings shows the SFTPGo account name.

## 0.1.0

- Connect SFTPGo with a user API key, kept by Bulwark's credential proxy (F1).
  The settings section (Settings → Add-ons → SFTPGo) shows the server and the
  number of items in the home folder, and offers Use another key and Disconnect.
- SFTPGo client with error messages for every failure (SPEC §8), one retry for
  reads, and path checks that refuse `..`.
- English and German.
- Removed the template's demo sidebar section and command.
