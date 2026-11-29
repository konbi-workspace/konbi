// Unsaved changes in the open file: asked about before Drive moves elsewhere (SPEC F19).
// The open editor holds them; every move inside Drive goes through openRoute (routes.js).

let held = null;                                        // {dirty(), ask(), given?}

/** The open editor's unsaved changes; returns how to let go. */
export function holdUnsaved(entry) {
  held = entry;
  return () => { if (held === entry) held = null; };
}

export const hasUnsaved = () => !!held && !held.given && !!held.dirty();

/** True when there is nothing to lose, or the person agrees to leave it: the changes then
 * count as given up (the pane may close), unless the move fails (keepAsking). */
export async function mayLeave() {
  if (!hasUnsaved()) return true;
  const editor = held;
  if (!(await editor.ask())) return false;
  editor.given = true;
  return true;
}

/** The move agreed to didn't happen: the changes are still there to lose. */
export const keepAsking = () => { if (held) held.given = false; };

/** The question itself. */
export const askToLeave = (api, name) => api.ui.confirm({
  title: api.i18n.t('editor.leaveTitle', { name }), message: api.i18n.t('editor.leaveText'),
  confirmLabel: api.i18n.t('editor.leave'), cancelLabel: api.i18n.t('common.cancel'), danger: true,
});
