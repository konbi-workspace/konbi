# konbi-photo-editor

What konbi's webmail plugins Drive and Photos share: first the photo editor (hence the
name), and what they show about space and
contents (the figures at the foot of the left menu, the bar under their lists).

The photo editor of konbi's webmail plugins Drive (`bulwark-sftpgo`) and Photos
(`bulwark-immich`): turn, mirror, crop by dragging, brightness, contrast, saturation, a
smaller size. All in the browser, no library. The original is never changed.

## Using it in a plugin

It is source, not a package: a folder of this repository, bundled by the plugin's own build.

```bash
git submodule add ../konbi-photo-editor.git shared/photo-editor
git submodule update --init                # after cloning or pulling a plugin
```

```js
import { PhotoEditor } from '../../shared/photo-editor/src/editor.js';
import { photoText } from '../../shared/photo-editor/src/locales.js';   // t() for 'photo.edit'
import { canEditPhoto, editedName } from '../../shared/photo-editor/src/photo.js';

h(PhotoEditor, { api, name, bytes, onSave: async (out) => keep(editedName(name, out.type), out.bytes), onClose });
```

The plugin only says how a copy is kept; the props are described in `src/editor.js`
(`tool`: opened to crop, turn or mirror).
`react` and `@plugin-host/ui` come from the plugin. Texts (English, French, German) are
registered by the editor: nothing to add to a manifest.

## Changing it

Change it here, commit, then move each plugin's submodule to that commit and release the
plugin. The tests run inside the plugins, whose Vitest `include` has
`shared/photo-editor/test/**/*.test.mjs`.

## Files

- `src/photo.js`: the edits (pure) and the canvas work
- `src/exif.js`: a JPEG copy keeps its camera data
- `src/tools.js`: the work of the image tools (resize, convert, compress): Drive's, and Photos' lighter copies
- `src/editor.js`: the editor's interface
- `src/locales.js`: its texts
- `src/status-bar.js`: the status bar and the left menu's space footer; `src/usage.js`, `src/size.js` its figures,
  `src/status-texts.js` its texts
- `src/texts.js`: how a shared part registers its texts

## License

AGPL-3.0-only.
