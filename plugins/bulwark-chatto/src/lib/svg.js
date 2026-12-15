// An `svg` block as a picture (SPEC 6.5). The picture is shown as an image, which runs no
// script and loads nothing; this file also keeps to Chatto's bounded set of shapes, so
// that a message can't make the app draw something costly. Movement is left out.
export const SVG_LIMITS = { source: 100_000, elements: 1000, depth: 32, pictures: 4 };

const SVG = 'http://www.w3.org/2000/svg';
const SHAPES = new Set(('svg g defs title desc path rect circle ellipse line polygon polyline text tspan linearGradient '
  + 'radialGradient stop').split(' '));
const ATTRIBUTES = new Set(('id viewBox preserveAspectRatio width height x y x1 y1 x2 y2 cx cy r rx ry fx fy fr d points '
  + 'transform fill fill-opacity fill-rule stroke stroke-width stroke-opacity stroke-linecap stroke-linejoin '
  + 'stroke-miterlimit stroke-dasharray stroke-dashoffset opacity font-family font-size font-weight font-style '
  + 'text-anchor dominant-baseline dx dy rotate textLength lengthAdjust gradientUnits gradientTransform '
  + 'spreadMethod offset stop-color stop-opacity').split(' '));
// A colour, or one of the picture's own gradients: never an address, never CSS input.
const LOCAL = /^url\(\s*(["']?)#[a-zA-Z_][\w.-]*\1\s*\)(\s+[#\w(),.% -]+)?$/;
const unsafe = (value) => /\\|\/\*|\b(var|env|attr)\s*\(/i.test(value) || (/url\s*\(/i.test(value) && !LOCAL.test(value.trim()));

/**
 * The picture's source with only what may be drawn, or null if it can't be shown.
 * `dom` gives DOMParser and XMLSerializer: the page's own.
 */
export function cleanSvg(source, dom = globalThis) {
  // No declarations: a parser would expand entities before anything could be checked.
  if (!dom.DOMParser || source.length > SVG_LIMITS.source || /<!\s*(DOCTYPE|ENTITY)\b/i.test(source)) return null;
  const document = new dom.DOMParser().parseFromString(source, 'image/svg+xml');
  const root = document.documentElement;
  if (!root || document.getElementsByTagName('parsererror').length || root.localName !== 'svg' || root.namespaceURI !== SVG) return null;
  const pending = [{ element: root, depth: 1 }];
  let count = 0;
  while (pending.length) {
    const { element, depth } = pending.pop();
    count += 1;
    if (count > SVG_LIMITS.elements || depth > SVG_LIMITS.depth) return null;
    for (const attribute of [...element.attributes]) {
      const namespaced = attribute.name === 'xmlns';
      if (!namespaced && (attribute.namespaceURI || !ATTRIBUTES.has(attribute.name) || unsafe(attribute.value))) element.removeAttributeNode(attribute);
    }
    for (const child of [...element.childNodes]) {
      if (child.nodeType === 1 && child.namespaceURI === SVG && SHAPES.has(child.localName)) pending.push({ element: child, depth: depth + 1 });
      else if (child.nodeType !== 3) element.removeChild(child);   // text stays, all else goes
    }
  }
  return new dom.XMLSerializer().serializeToString(root);
}
