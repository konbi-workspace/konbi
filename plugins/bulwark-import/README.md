# Import (Bulwark plugin)

Adds **Settings > Import**: a person brings the mail they have at Gmail into their mailbox.
The specification is in [SPEC.md](SPEC.md). The copying is done by `import-service`, in
`konbi/infra` (`stack/import-service/`); this plugin is only the page.

- `npm test` runs the tests, `npm run package` writes `bulwark-import.zip`.
