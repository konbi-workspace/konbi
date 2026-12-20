// konbi: a page of another app shown inside a plugin's page, outside the sandbox.
//
// A plugin frame has an opaque origin, and so has every frame inside it: an app
// that keeps a session, a service worker or local storage (SilverBullet, in
// Drive's Bullets folder) cannot run there. The plugin asks the host instead:
// `ui.showFrame({ url, rect })`. The host lays a frame of its own over the
// plugin's frame, at `rect` (the plugin's coordinates), with the app's own
// origin. Only an origin the plugin's manifest names in `frameOrigins` is
// accepted (the page's CSP allows those already), over https.
//
// The frame follows the plugin's frame (resized, scrolled, moved), is clipped to
// it, and is hidden while the plugin's frame is (another app shown). Hiding it
// keeps the app's document: the next show is instant and nothing typed is lost.

export interface OverlayRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** What a frame shown this way may do: an app of the stack's own, signed in. */
export const OVERLAY_SANDBOX =
  'allow-scripts allow-same-origin allow-forms allow-popups allow-popups-to-escape-sandbox allow-downloads allow-modals';
const OVERLAY_ALLOW = 'clipboard-write; fullscreen';

function normalOrigin(value: string): string | null {
  try {
    const u = new URL(value);
    if (u.protocol !== 'https:' && !(u.protocol === 'http:' && (u.hostname === 'localhost' || u.hostname === '127.0.0.1'))) return null;
    return u.origin.toLowerCase();
  } catch {
    return null;
  }
}

/** The url if its origin is one the manifest names, else null. */
export function allowedOverlayUrl(url: unknown, frameOrigins: readonly string[] | undefined): string | null {
  if (typeof url !== 'string' || url.length > 2048) return null;
  const origin = normalOrigin(url);
  if (!origin) return null;
  const allowed = (frameOrigins ?? []).map((o) => normalOrigin(o)).filter(Boolean);
  return allowed.includes(origin) ? url : null;
}

/** A plugin's rect, checked: finite, not negative in size. */
export function checkOverlayRect(value: unknown): OverlayRect | null {
  if (!value || typeof value !== 'object') return null;
  const r = value as Record<string, unknown>;
  const n = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : NaN);
  const rect = { left: n(r.left), top: n(r.top), width: n(r.width), height: n(r.height) };
  if (Object.values(rect).some(Number.isNaN) || rect.width < 0 || rect.height < 0) return null;
  return rect;
}

function visible(el: HTMLElement): boolean {
  if (!el.isConnected) return false;
  const check = (el as HTMLElement & { checkVisibility?: (o?: object) => boolean }).checkVisibility;
  if (check) return check.call(el, { checkOpacity: false, checkVisibilityCSS: true });
  return el.getClientRects().length > 0;
}

export class OverlayFrame {
  readonly el: HTMLIFrameElement;
  private rect: OverlayRect | null = null;
  private shown = false;
  private raf = 0;
  private last = '';

  constructor(private readonly host: HTMLIFrameElement, url: string, title: string) {
    const el = document.createElement('iframe');
    el.setAttribute('sandbox', OVERLAY_SANDBOX);
    el.setAttribute('allow', OVERLAY_ALLOW);
    el.setAttribute('referrerpolicy', 'no-referrer');
    el.setAttribute('data-plugin-overlay-frame', '');
    el.title = title;
    Object.assign(el.style, { position: 'fixed', border: '0', margin: '0', padding: '0', display: 'none', left: '0px', top: '0px', width: '0px', height: '0px', colorScheme: 'normal', background: 'transparent' });
    el.src = url;
    this.el = el;
    // Next to the plugin's frame: drawn just above it, under the host's menus and
    // dialogs (portals at the end of the page).
    host.insertAdjacentElement('afterend', el);
  }

  get url(): string {
    return this.el.src;
  }

  navigate(url: string): void {
    if (this.el.src !== url) this.el.src = url;
  }

  show(rect: OverlayRect): void {
    this.rect = rect;
    this.shown = true;
    if (!this.raf) this.tick();
  }

  hide(): void {
    this.shown = false;
    this.el.style.display = 'none';
    this.last = '';
    if (this.raf) cancelAnimationFrame(this.raf);
    this.raf = 0;
  }

  destroy(): void {
    this.hide();
    this.el.remove();
  }

  /** Follows the plugin's frame while shown; a frame with nothing to change costs one read. */
  private tick = (): void => {
    this.raf = 0;
    if (!this.shown || !this.rect) return;
    this.place();
    this.raf = requestAnimationFrame(this.tick);
  };

  private place(): void {
    const rect = this.rect!;
    if (!visible(this.host)) {
      if (this.el.style.display !== 'none') this.el.style.display = 'none';
      this.last = '';
      return;
    }
    const h = this.host.getBoundingClientRect();
    // The plugin's rect, in the page, clipped to the plugin's frame.
    const left = Math.max(h.left, h.left + rect.left);
    const top = Math.max(h.top, h.top + rect.top);
    const right = Math.min(h.right, h.left + rect.left + rect.width);
    const bottom = Math.min(h.bottom, h.top + rect.top + rect.height);
    const width = Math.max(0, right - left);
    const height = Math.max(0, bottom - top);
    const key = `${left}|${top}|${width}|${height}`;
    if (key === this.last) return;
    this.last = key;
    const s = this.el.style;
    s.display = width > 0 && height > 0 ? 'block' : 'none';
    s.width = `${width}px`;
    s.height = `${height}px`;
    s.left = `${left}px`;
    s.top = `${top}px`;
    // `fixed` is relative to the viewport unless an ancestor has a transform:
    // where it lands is measured once and the difference taken off.
    const got = this.el.getBoundingClientRect();
    const dx = got.left - left;
    const dy = got.top - top;
    if (Math.abs(dx) > 0.5 || Math.abs(dy) > 0.5) {
      s.left = `${left - dx}px`;
      s.top = `${top - dy}px`;
    }
  }
}
