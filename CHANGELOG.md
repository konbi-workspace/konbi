# Changelog

## Unreleased

- Connect SFTPGo with a user API key, kept by Bulwark's credential proxy (F1).
  The settings section (Settings → Add-ons → SFTPGo) shows the server and the
  number of items in the home folder, and offers Use another key and Disconnect.
- SFTPGo client with error messages for every failure (SPEC §8), one retry for
  reads, and path checks that refuse `..`.
- English and German.
- Removed the template's demo sidebar section and command.
