/** konbi: Authelia's sign-out page, which comes back to this webmail. */
export function autheliaSignOutUrl(autheliaUrl: string): string {
  return `${autheliaUrl}/logout?rd=${encodeURIComponent(`${window.location.origin}/`)}`;
}
