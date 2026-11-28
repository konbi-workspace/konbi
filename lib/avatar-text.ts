// An avatar's letters and colours. Every avatar in the app, the plugin kit's too,
// takes them from here, so one person looks the same everywhere. No stores, hooks or
// platform code: the plugin sandbox's bundle imports this file.

import { getLuminance, parseColor } from "@/lib/color-transform";

/** Deterministic avatar/accent color from an email string */
export function generateAvatarColor(email: string): string {
  let hash = 0;
  for (let i = 0; i < email.length; i++) {
    hash = ((hash << 5) - hash + email.charCodeAt(i)) | 0;
  }
  // 12 distinct, accessible hues
  const colors = [
    '#2563eb', // blue
    '#7c3aed', // violet
    '#db2777', // pink
    '#dc2626', // red
    '#ea580c', // orange
    '#d97706', // amber
    '#65a30d', // lime
    '#16a34a', // green
    '#0d9488', // teal
    '#0891b2', // cyan
    '#6366f1', // indigo
    '#9333ea', // purple
  ];
  return colors[Math.abs(hash) % colors.length];
}

// An unspaced Han-character name is usually surname + given name. Compound
// surnames take two characters, so the given name of 司马光 starts at the
// third character, not the second.
const HAN_CHAR = /\p{Script=Han}/u;
const COMPOUND_SURNAMES = new Set([
  "欧阳", "司马", "上官", "诸葛", "东方", "独孤", "南宫", "万俟", "闻人",
  "夏侯", "令狐", "尉迟", "公孙", "长孙", "慕容", "司徒", "司空", "皇甫",
  "宇文", "呼延", "端木", "申屠", "公冶", "太叔", "西门", "鲜于", "闾丘",
  "轩辕", "百里", "拓跋", "澹台", "谷梁",
]);

/**
 * The given-name initials of a Han-script name: Chinese names are written
 * without spaces, so the Western "first letters of the words" rule
 * degenerates to the first two characters of the whole string - the surname
 * plus one character of the given name (王阳明 showed 王阳). What reads
 * naturally there is the given name instead: 王阳明 → 阳明, 陈阳 → 陈阳,
 * 司马光 → 光. Only a name made entirely of Han characters takes this path;
 * anything mixed, Latin, or kana keeps the Western rule.
 *
 * Accepted lengths: 2 (the whole name), 3 (surname + 2-char given name),
 * and 4 only with a known compound surname. Anything longer falls back to
 * the Western rule: the surname/given-name split of a 4+ character Han
 * string is not guessable (Japanese 山田太郎 is 1+3, 高桥和也 is 2+2), so
 * slicing at any fixed point produces a cross-boundary pair that is
 * neither a name nor a surname - worse than the plain leading characters.
 *
 * Known trade-off at 3 characters: Chinese 1+2 is the dominant shape this
 * rule exists for, and Japanese 1+2 (林太郎 → 太郎) cuts the same way, but
 * a Japanese 2+1 name (田中実) slices to 中実, a cross-boundary pair.
 * Script alone cannot tell the languages apart, and a surname dictionary
 * is out of scope, so the majority case wins.
 * Korean names in Hangul are NOT Han script (김 is \p{Script=Hangul}) and
 * never take this path; they keep the Western rule.
 */
function hanGivenName(name: string): string | null {
  const compact = name.replace(/\s+/g, "");
  if (compact.length < 2) return null;
  for (const ch of compact) {
    if (!HAN_CHAR.test(ch)) return null;
  }
  if (compact.length === 2) return compact;
  const compound = COMPOUND_SURNAMES.has(compact.slice(0, 2));
  if (compact.length === 3) return compound ? compact.slice(2, 3) : compact.slice(1, 3);
  if (compact.length === 4 && compound) return compact.slice(2, 4);
  return null;
}

// A display name that is only an address, as many headers and contacts have.
function isAddress(value: string): boolean {
  const v = value.trim();
  return v.includes("@") && !/\s/.test(v);
}

/**
 * The letters shown when an avatar has no picture. Every avatar in the app
 * takes them from here, so one person gets the same letters everywhere,
 * whether a place knows only their address or passes the address as the name.
 * A name gives its first and last word's first letters, or the first two
 * letters of a single word. Without a real name, the part of the address
 * before the @ is read as one, split at dots, dashes, underscores and plus
 * signs: "max.mustermann@" gives "MM", "xaver@" gives "XA".
 */
export function avatarInitials(name?: string, email?: string): string {
  const realName = name && !isAddress(name) ? name.trim() : "";
  const address = (email?.trim() || (name && isAddress(name) ? name.trim() : ""));
  const source = realName || (address.split("@")[0] ?? "").split(/[._+-]+/).filter(Boolean).join(" ");
  if (!source) return "?";
  const han = hanGivenName(source);
  if (han) return han;
  const parts = source
    .split(/\s+/)
    .map((p) => p.replace(/^[^\p{L}\p{N}]+/u, ""))
    .filter((p) => p.length > 0);
  if (parts.length >= 2) {
    return `${Array.from(parts[0])[0]}${Array.from(parts[parts.length - 1])[0]}`.toUpperCase();
  }
  if (parts.length === 1) {
    return Array.from(parts[0]).slice(0, 2).join("").toUpperCase();
  }
  return Array.from(source).slice(0, 2).join("").toUpperCase();
}

/**
 * The background behind the initials: picked from the address, so a person
 * has one colour whether or not a place knows their name. Only without an
 * address does the name pick it.
 */
export function avatarColor(name?: string, email?: string): string {
  const key = email?.trim().toLowerCase() || (name && isAddress(name) ? name.trim().toLowerCase() : name?.trim()) || "";
  return generateAvatarColor(key);
}

/**
 * White or black initials, whichever contrasts more with the background.
 * One of the two always reaches 4.58:1, so the initials pass 4.5:1 on every
 * generated colour (white alone failed on yellows and greens).
 */
export function initialsColor(background: string): string {
  const rgb = parseColor(background);
  if (!rgb) return '#ffffff';
  const l = getLuminance(rgb.r, rgb.g, rgb.b);
  return 1.05 / (l + 0.05) >= (l + 0.05) / 0.05 ? '#ffffff' : '#000000';
}
