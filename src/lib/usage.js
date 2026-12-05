// The space a person's photos take, from Immich, for the status bar (SPEC F18).

/** {used, quota} in bytes from Immich's /users/me; quota 0: no limit. null if it isn't told. */
export function toUsage(me) {
  const used = me?.quotaUsageInBytes;
  return Number.isFinite(used) ? { used, quota: Number(me.quotaSizeInBytes) || 0 } : null;
}
