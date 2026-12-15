// Shared vaults as the screens see them: who may do what (SPEC 9, M4).
export const OWNER = 0;
export const ADMIN = 1;
export const MEMBER = 2;
export const INVITED = 0;
export const ACCEPTED = 1;      // added, waiting for an owner's vault to give them the key
export const CONFIRMED = 2;
export const OWNERS_NEEDED = 2;

/** What a member may do in a collection. Managing people and collections is the owner's. */
export const ROLES = Object.freeze(['none', 'read', 'edit']);

/** A member's access to a collection, as one word. */
export function roleOf(access) {
  if (!access) return 'none';
  return access.readOnly && !access.manage ? 'read' : 'edit';
}

/** What the server is told for a choice of roles: { collection id: role }. */
export const accessList = (roles) => Object.entries(roles).filter(([, role]) => role !== 'none')
  .map(([id, role]) => ({ id, readOnly: role === 'read', hidePasswords: false, manage: false }));

export const isOwner = (member) => member.type === OWNER || member.type === ADMIN;

export const confirmedOwners = (members) => members.filter((m) => m.type === OWNER && m.status === CONFIRMED).length;

/** The items a member can open: an owner's every item, else those of their collections. */
export function openTo(member, items, organizationId) {
  const mine = new Set((member.collections ?? []).map((c) => c.id));
  return items.filter((i) => i.organizationId === organizationId && !i.deletedDate
    && (isOwner(member) || (i.collectionIds ?? []).some((id) => mine.has(id))));
}

/** Whether new items may go into a shared vault: an owner's sign that it is safe to. */
export const ready = (organisation) => organisation.owners === undefined || organisation.owners >= OWNERS_NEEDED;

/** The collections new items may go into: writable ones, of vaults that are ready. */
export function writable(data) {
  const open = new Set((data.organisations ?? []).filter(ready).map((o) => o.id));
  return (data.collections ?? []).filter((c) => !c.readOnly && !c.unreadable && open.has(c.organizationId));
}
