// The picture viewer's geometry (SPEC F14): zoom, drag and turn, without React.
// view = {scale: null (fitted) | factor, x, y (offset of the picture's centre), turn}.

export const ZOOM_MAX = 8;
export const ZOOM_MIN = 0.1;
export const ZOOM_STEP = 1.25;
export const FITTED = { scale: null, x: 0, y: 0, turn: 0 };

/** The picture's width and height as turned. */
const turned = (picture, turn) => (turn % 180 ? { w: picture.h, h: picture.w } : picture);

/** The factor that shows the whole picture; small ones are not blown up. */
export function fitScale(picture, box, turn = 0) {
  const p = turned(picture, turn);
  if (!p.w || !p.h || !box.w || !box.h) return 1;
  return Math.min(1, box.w / p.w, box.h / p.h);
}

export const scaleOf = (view, picture, box) => view.scale ?? fitScale(picture, box, view.turn);

/** Keeps a picture larger than the box covering it, and a smaller one in the middle. */
export function clamp(view, picture, box) {
  const p = turned(picture, view.turn);
  const s = scaleOf(view, picture, box);
  const within = (v, size, room) => { const spare = Math.max(0, (size * s - room) / 2); return Math.min(spare, Math.max(-spare, v)) || 0; };
  return { ...view, x: within(view.x, p.w, box.w), y: within(view.y, p.h, box.h) };
}

/** Zoom by `factor`, keeping what is under `point` (from the box's centre) where it is. */
export function zoomBy(view, factor, picture, box, point = { x: 0, y: 0 }) {
  const before = scaleOf(view, picture, box);
  const low = Math.min(ZOOM_MIN, fitScale(picture, box, view.turn));
  const scale = Math.min(ZOOM_MAX, Math.max(low, before * factor));
  const k = scale / before;
  return clamp({ ...view, scale, x: point.x - (point.x - view.x) * k, y: point.y - (point.y - view.y) * k }, picture, box);
}

export const pan = (view, dx, dy, picture, box) => clamp({ ...view, x: view.x + dx, y: view.y + dy }, picture, box);

/** What a wheel event does: Shift (or Ctrl, which is also a touchpad's pinch) zooms by
 * `factor`; otherwise the picture moves by dx, dy. Some browsers report a turn with Shift
 * held as sideways. Wheels that count in lines are brought to pixels. */
export function wheel(e) {
  const unit = e.deltaMode ? 33 : 1;
  if (e.shiftKey || e.ctrlKey) return { factor: Math.exp(-(e.deltaY || e.deltaX) * unit * 0.0015) };
  return { dx: -e.deltaX * unit || 0, dy: -e.deltaY * unit || 0 };
}

/** A click: fitted ⇄ actual size (a picture that fits at actual size doubles). */
export function toggle(view, picture, box, point) {
  if (view.scale !== null) return { ...FITTED, turn: view.turn };
  const fit = fitScale(picture, box, view.turn);
  return zoomBy(view, (fit < 1 ? 1 : 2) / fit, picture, box, point);
}

/** A quarter turn clockwise, fitted again. The file isn't changed. */
export const rotate = (view) => ({ ...FITTED, turn: (view.turn + 90) % 360 });
