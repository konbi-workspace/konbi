// Made-up content for the design screen (not Chat's data; nothing is sent).

const sketch = `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="360" viewBox="0 0 640 360">
<rect width="640" height="360" fill="#f1f5f9"/><rect x="24" y="24" width="592" height="40" rx="8" fill="#fff"/>
<rect x="40" y="38" width="120" height="12" rx="6" fill="#2563eb"/><rect x="24" y="80" width="150" height="256" rx="8" fill="#fff"/>
<g fill="#cbd5e1"><rect x="40" y="100" width="110" height="10" rx="5"/><rect x="40" y="124" width="90" height="10" rx="5"/><rect x="40" y="148" width="104" height="10" rx="5"/></g>
<rect x="190" y="80" width="426" height="120" rx="8" fill="#dbeafe"/><g fill="#fff"><rect x="190" y="216" width="205" height="120" rx="8"/><rect x="411" y="216" width="205" height="120" rx="8"/></g></svg>`;

export const PEOPLE = {
  you: { name: 'You', email: 'you@example.com' },
  alice: { name: 'Alice Martin', email: 'alice@example.com', presence: 'online' },
  bruno: { name: 'Bruno Keller', email: 'bruno@example.com', presence: 'away' },
  chloe: { name: 'Chloé Dubois', email: 'chloe@example.com', presence: 'online' },
  david: { name: 'David Weber', email: 'david@example.com', presence: 'offline' },
};

export const ROOMS = [
  { id: 'general', name: 'general', topic: 'Everything that concerns everyone', members: 12 },
  { id: 'design', name: 'design', topic: 'Screens, drafts and feedback', members: 5, unread: 2, call: ['alice', 'chloe'] },
  { id: 'release', name: 'release', topic: 'Planning the next version', members: 7, unread: 1 },
  { id: 'management', name: 'management', topic: 'Private', members: 3, private: true },
  { id: 'random', name: 'random', topic: '', members: 9 },
];

export const DIRECT = [
  { id: 'dm-alice', people: ['alice'], unread: 1 },
  { id: 'dm-bruno', people: ['bruno'] },
  { id: 'dm-group', people: ['chloe', 'david'] },
  { id: 'dm-you', people: ['you'] },
];

export const MESSAGES = {
  design: [
    { id: 'm1', day: 'Yesterday', who: 'alice', time: '16:02', body: 'Here is the first draft of the **start page**. What do you think?',
      image: { src: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(sketch)}`, name: 'start-page.png' } },
    { id: 'm2', day: 'Yesterday', who: 'bruno', time: '16:10', body: 'Much clearer. Two things:\n\n1. the menu could be narrower\n2. keep the same header height as `Mail`',
      reactions: [{ emoji: '👍', count: 2, mine: true }, { emoji: '🎉', count: 1 }],
      thread: { count: 2, last: 'yesterday at 16:31', people: ['alice', 'chloe'], replies: [
        { id: 't1', who: 'alice', time: '16:24', body: 'Agreed on the header. I will use Bulwark’s.' },
        { id: 't2', who: 'chloe', time: '16:31', body: 'The menu is fine on my screen, but check the phone layout.' },
      ] } },
    { id: 'm3', day: 'Today', who: 'chloe', time: '09:12', body: 'Notes from this morning are in Drive, and attached here.', file: { name: 'Start page notes.pdf', size: '240 KB' } },
    { id: 'm4', day: 'Today', who: 'chloe', time: '09:13', body: 'The colours follow the theme now, light and dark.' },
    { id: 'm5', day: 'Today', who: 'david', time: '10:47', unread: true, mention: true, body: '@you can you check the spacing before the call? See https://example.com/spec' },
    { id: 'm6', day: 'Today', who: 'alice', time: '10:51', unread: true, body: '```css\n.header { height: 56px; }\n```' },
  ],
  general: [
    { id: 'g1', day: 'Today', who: 'bruno', time: '08:30', body: 'Good morning :wave:' },
    { id: 'g2', day: 'Today', who: 'alice', time: '08:34', body: 'Morning! Reminder: the office is closed on Friday.' },
  ],
  release: [{ id: 'r1', day: 'Today', who: 'david', time: '11:05', unread: true, body: 'Version plan:\n\n| Step | Who |\n|---|---|\n| Test | Chloé |\n| Release | David |' }],
  'dm-alice': [{ id: 'a1', day: 'Today', who: 'alice', time: '11:20', unread: true, body: 'Do you have ten minutes this afternoon?' }],
};
