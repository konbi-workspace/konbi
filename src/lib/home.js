// The webmail's Home page (konbi): the unread notifications, as the background reads them.
import { groupNotificationOccurrences } from '@chatto/client/api/notifications';
import { summary, targetPath } from './notify.js';
import { tr } from './i18n.js';

/** `page` is the newest page of notifications; returns the widget's data. */
export function homeWidget(page) {
  const unread = page.occurrences.filter((o) => o.unread);
  const rows = groupNotificationOccurrences(unread).slice(0, 5).map((group) => {
    const target = group.openTarget;
    return {
      title: summary(group.occurrences),
      subtitle: target.room?.name ? `#${target.room.name}` : undefined,
      path: targetPath(target) ?? 'notifications',
    };
  });
  return { pageId: 'chat', title: 'Chat', icon: 'message-circle', rows, empty: tr('No unread notifications.') };
}
