// The phone's upload button: round, 56 px, at the bottom right, like the webmail's own in
// Mail, Calendar, Contacts and Files.
import { createElement as h } from 'react';
import { Button, Icon } from '@plugin-host/ui';

/** The height to leave free under a list, so that its last row can scroll clear of the button. */
export const UPLOAD_BUTTON_ROOM = 88;

const style = {
  position: 'fixed', insetInlineEnd: 16, bottom: 16, zIndex: 10, width: 56, height: 56, borderRadius: 9999,
  boxShadow: '0 10px 15px -3px rgb(0 0 0 / .1), 0 4px 6px -4px rgb(0 0 0 / .1)',
};

/** `above`: what the button stays clear of, at the bottom. */
export function PhoneUploadButton({ label, onClick, disabled = false, testid, above = 0 }) {
  // rounded-full replaces the kit's rounded-md, which a theme may restyle into a square.
  return h(Button, { size: 'icon-lg', className: 'rounded-full', 'aria-label': label, title: label, disabled, onClick, style: { ...style, bottom: style.bottom + above }, 'data-testid': testid },
    h(Icon, { name: 'upload', size: 'lg', className: 'h-6 w-6' }));
}
