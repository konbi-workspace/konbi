// The Image button (F54): every action on a picture is in its menu, on a ticked picture and on
// an open one. `onRetouch` null: the photo editor can't open this file (gif). Actions on several
// pictures (konbi/infra#57) belong here too.
import { createElement as h } from 'react';
import { ToolbarButton } from '@plugin-host/ui';
import { NewMenu } from './new-menu.js';

const TOOLS = [['crop', 'crop'], ['rotate', 'rotate-clockwise'], ['flip', 'flip-vertical'], ['resize', 'resize'],
  ['convert', 'transform'], ['compress', 'arrows-minimize'], ['strip', 'eraser']];

export function ImageMenu({ api, onTool, onRetouch = null, compact = false, busy = false, disabled = false }) {
  const t = api.i18n.t;
  const label = t('img.menu');
  return h(NewMenu, {
    label,
    items: [
      ...(onRetouch ? [{ id: 'retouch', icon: 'adjustments-horizontal', label: t('img.retouch'), onSelect: onRetouch }] : []),
      ...TOOLS.map(([id, icon]) => ({ id, icon, label: t(`img.tool.${id}`), onSelect: () => onTool(id) })),
    ],
    trigger: (m) => h(ToolbarButton, { icon: 'photo', label, compact, busy, disabled, onClick: m.toggle }),
  });
}
