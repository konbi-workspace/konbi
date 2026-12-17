// The Image button (F54): every action on a picture is in its menu, on a ticked picture and on
// an open one. Crop, Rotate and Flip open the photo editor on that tool (`onEdit(tool)`; null where
// it can't show this picture). `retouch`: also offer the whole editor (not for a gif). Actions on several
// pictures (konbi/infra#57) belong here too.
import { createElement as h } from 'react';
import { ToolbarButton } from '@plugin-host/ui';
import { NewMenu } from './new-menu.js';

const EDITED = [['crop', 'crop'], ['rotate', 'rotate-clockwise'], ['flip', 'flip-vertical']];   // in the editor
const TOOLS = [['resize', 'resize'], ['convert', 'transform'], ['compress', 'arrows-minimize'], ['strip', 'eraser']];   // a dialog

export function ImageMenu({ api, onTool, onEdit = null, retouch = false, compact = false, busy = false, disabled = false }) {
  const t = api.i18n.t;
  const label = t('img.menu');
  const item = (run) => ([id, icon]) => ({ id, icon, label: t(`img.tool.${id}`), onSelect: () => run(id) });
  return h(NewMenu, {
    label,
    items: [
      ...(onEdit && retouch ? [{ id: 'retouch', icon: 'adjustments-horizontal', label: t('img.retouch'), onSelect: () => onEdit(null) }] : []),
      ...(onEdit ? EDITED.map(item(onEdit)) : []),
      ...TOOLS.map(item(onTool)),
    ],
    trigger: (m) => h(ToolbarButton, { icon: 'photo', label, compact, busy, disabled, onClick: m.toggle }),
  });
}
