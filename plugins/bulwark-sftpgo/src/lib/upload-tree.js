// Uploading whole folders (SPEC F27): what was chosen or dropped, as files with their place
// inside the folder, and that place made safe to create.

export const MOST_FILES = 2000;
const SKIP = new Set(['.DS_Store', 'Thumbs.db']);

/** A path inside an uploaded folder, cleaned part by part; null for one that isn't safe. */
export function cleanRelative(path) {
  const parts = String(path ?? '').split('/').filter((p) => p !== '' && p !== '.');
  const out = parts.map((p) => p.replace(/[\u0000-\u001f\u007f]/g, '').replace(/\\/g, '-').slice(0, 255));
  return out.length && out.every((p) => p && p !== '..') ? out.join('/') : null;
}

/** Folders from what an input gave: [{name, files: [{file, path}], empty: []}], and loose files. */
export function groupFolders(items, emptyFolders = []) {
  const folders = new Map();
  const loose = [];
  const folder = (name) => folders.get(name) ?? folders.set(name, { name, files: [], empty: [] }).get(name);
  for (const { file, path } of items) {
    const clean = cleanRelative(path);
    if (!clean || SKIP.has(clean.split('/').pop())) continue;
    const cut = clean.indexOf('/');
    if (cut < 0) loose.push(file);
    else folder(clean.slice(0, cut)).files.push({ file, path: clean.slice(cut + 1) });
  }
  for (const path of emptyFolders) {
    const clean = cleanRelative(path);
    if (!clean) continue;
    const cut = clean.indexOf('/');
    if (cut < 0) folder(clean);
    else folder(clean.slice(0, cut)).empty.push(clean.slice(cut + 1));
  }
  return { folders: [...folders.values()], loose };
}

/** What a folder input chose. */
export const fromInput = (files) => [...files].map((file) => ({ file, path: file.webkitRelativePath || file.name }));

/** The entries of a drop, which must be taken before the drop event ends; null without folders. */
export function droppedEntries(dataTransfer) {
  const entries = [...(dataTransfer?.items ?? [])].map((i) => i.webkitGetAsEntry?.()).filter(Boolean);
  return entries.some((e) => e.isDirectory) ? entries : null;
}

/** Everything under dropped entries: {items: [{file, path}], empty: [paths]}. */
export async function readEntries(entries, most = MOST_FILES) {
  const items = []; const empty = [];
  const fileOf = (entry) => new Promise((resolve, reject) => entry.file(resolve, reject));
  const childrenOf = async (entry) => {
    const reader = entry.createReader();
    const all = [];
    // A browser hands a folder's entries out in batches, until an empty one.
    for (;;) {
      const batch = await new Promise((resolve, reject) => reader.readEntries(resolve, reject));
      if (!batch.length) return all;
      all.push(...batch);
    }
  };
  const walk = async (entry, path) => {
    if (items.length > most) return;
    if (entry.isFile) { items.push({ file: await fileOf(entry), path }); return; }
    const children = await childrenOf(entry);
    if (!children.length) empty.push(path);
    for (const child of children) await walk(child, `${path}/${child.name}`);
  };
  for (const entry of entries) await walk(entry, entry.name);
  return { items, empty };
}
