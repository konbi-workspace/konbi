// An appointment type as the form edits it, and as the service takes it.
export const DURATIONS = [15, 30, 45, 60, 90, 120];
export const DAYS = [0, 1, 2, 3, 4, 5, 6];          // 0 is Monday

export const blank = () => ({ id: '', title: '', minutes: 30, days: [0, 1, 2, 3, 4], from: '09:00', to: '12:00', from2: '14:00', to2: '17:00', meeting: true, place: '' });

export function toForm(type) {
  const [first = ['', ''], second = ['', '']] = type.hours ?? [];
  return { ...type, from: first[0], to: first[1], from2: second[0], to2: second[1] };
}

export function fromForm({ from, to, from2, to2, ...rest }) {
  return { ...rest, title: rest.title.trim(), place: rest.meeting ? '' : rest.place.trim(), hours: [[from, to], [from2, to2]].filter(([a, b]) => a && b) };
}

/** The whole list with this one added, or in its old place. */
export const withType = (types, type) => (type.id && types.some((k) => k.id === type.id) ? types.map((k) => (k.id === type.id ? type : k)) : [...types, type]);

/** "Mon" for 0, in the person's language: 2024-01-01 was a Monday. */
export const dayName = (day, language) => new Date(Date.UTC(2024, 0, 1 + day, 12)).toLocaleDateString(language, { weekday: 'short', timeZone: 'UTC' });
