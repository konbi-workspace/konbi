// Sample data for the mock-up (nothing is read from or sent to a server yet).
export const DOMAIN = 'konbi.cc';
export const GROUPS = ['mail', 'files', 'konbi', 'lldap_admin'];
export const PEOPLE = [
  { uid: 'lip', name: 'Lip Konbi', outside: 'lip@example.org', state: 'active', groups: ['mail', 'files', 'konbi', 'lldap_admin'], aliases: ['info@konbi.cc'], last: '2026-12-02 08:41', invited: '2026-11-26', quota: { mail: [1.2, 5], drive: [3.4, 20], photos: [8.1, 20] }, steps: { ldap: 'done', mail: 'done', drive: 'done', photos: 'done', invite: 'done' } },
  { uid: 'marie', name: 'Marie Dupont', outside: 'marie.dupont@example.fr', state: 'invited', groups: ['mail', 'files'], aliases: [], last: null, invited: '2026-12-01', quota: { mail: [0, 2], drive: [0, 5], photos: [0, 5] }, steps: { ldap: 'done', mail: 'done', drive: 'failed', photos: 'waiting', invite: 'done' } },
  { uid: 'jean', name: 'Jean Martin', outside: 'jean.martin@example.com', state: 'active', groups: ['mail', 'files', 'konbi'], aliases: ['j.martin@konbi.cc'], last: '2026-12-01 17:20', invited: '2026-11-28', quota: { mail: [0.4, 2], drive: [1.1, 5], photos: [2.9, 5] }, steps: { ldap: 'done', mail: 'done', drive: 'done', photos: 'done', invite: 'done' } },
  { uid: 'sophie', name: 'Sophie Bernard', outside: 'sophie@example.net', state: 'disabled', groups: ['mail'], aliases: [], last: '2026-11-20 09:02', invited: '2026-11-15', quota: { mail: [0.9, 2], drive: [0, 5], photos: [0, 5] }, steps: { ldap: 'done', mail: 'done', drive: 'done', photos: 'done', invite: 'done' } },
];
export const GROUP_LIST = [
  { id: 'konbi', members: 2, folder: '/konbi', album: 'konbi' },
  { id: 'files', members: 3, folder: null, album: null },
  { id: 'mail', members: 4, folder: null, album: null },
];
// kind: invite | account | access | storage | disable | delete | failure. `who` is the administrator.
export const JOURNAL = [
  { at: '2026-12-02 09:12', who: 'lip', kind: 'failure', target: 'marie', text: 'Drive account failed: SFTPGo answered 503 (retry offered)' },
  { at: '2026-12-02 09:12', who: 'lip', kind: 'invite', target: 'marie', text: 'invited, invitation sent to marie.dupont@example.fr' },
  { at: '2026-12-01 18:40', who: 'lip', kind: 'disable', target: 'sophie', text: 'disabled; sessions and app passwords ended' },
  { at: '2026-12-01 16:05', who: 'lip', kind: 'storage', target: 'jean', text: 'Photos space changed from 2 GB to 5 GB' },
  { at: '2026-12-01 16:02', who: 'lip', kind: 'access', target: 'jean', text: 'added to group konbi; address j.martin@konbi.cc added' },
  { at: '2026-11-28 10:03', who: 'lip', kind: 'invite', target: 'jean', text: 'invited, invitation sent to jean.martin@example.com' },
  { at: '2026-11-26 14:20', who: 'lip', kind: 'account', target: 'lip', text: 'first administrator made by the install' },
];
