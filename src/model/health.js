// Passwords worth changing: weak ones, and ones used by more than one login. Worked out in
// memory; nothing is sent anywhere.
import { strength } from './password.js';

export function health(items) {
  const logins = items.filter((i) => !i.deletedDate && !i.unreadable && i.login?.password);
  const by = new Map();
  for (const i of logins) by.set(i.login.password, [...(by.get(i.login.password) ?? []), i]);
  const name = (a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base', numeric: true });
  return {
    checked: logins.length,
    weak: logins.filter((i) => strength(i.login.password) <= 2).sort(name),
    reused: [...by.values()].filter((group) => group.length > 1).map((group) => group.sort(name)),
  };
}
