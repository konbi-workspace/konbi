// What the folder or the selection holds, for the status bar (SPEC F32).

/** How many items, and what the files among them weigh (folders' contents aren't known). */
export function weigh(entries) {
  return { count: entries.length, size: entries.reduce((sum, e) => sum + (e.isDir ? 0 : Number(e.size) || 0), 0) };
}
