// Reads one theme's colours out of the shared theme.css, for the tests.
import fs from 'node:fs';
import path from 'node:path';

const css = fs.readFileSync(path.join(import.meta.dirname, '..', 'src/renderer/shared/theme/theme.css'), 'utf8')
  .replace(/\/\*[\s\S]*?\*\//g, '');

const declarations = (selector) => {
  const at = css.indexOf(`${selector} {`);
  if (at < 0) return {};
  const body = css.slice(css.indexOf('{', at) + 1, css.indexOf('}', at));
  return Object.fromEntries([...body.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)].map(m => [m[1], m[2].trim()]));
};

/** `{ page, bar }`: the theme's names on the page, and inside its top bar. */
export function themeColours(id) {
  const page = declarations(`:root[data-theme="${id}"]`);
  const bar = { ...page, ...declarations(`:root[data-theme="${id}"] :is(.toolbar, .tabstrip, .sidebar)`) };
  return { page, bar };
}

const rgb = (colour) => {
  const hex = /^#([0-9a-f]{6})$/i.exec(colour);
  if (hex) return [0, 2, 4].map(i => parseInt(hex[1].slice(i, i + 2), 16));
  // The bar colour is slightly see-through; the browser draws it solid
  const parts = /^rgba?\(([^)]+)\)$/.exec(colour);
  if (parts) return parts[1].split(',').slice(0, 3).map(Number);
  throw new Error(`Not a colour this reads: ${colour}`);
};

const luminance = (colour) => rgb(colour)
  .map(v => v / 255)
  .map(v => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
  .reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0);

export function contrast(a, b) {
  const [low, high] = [luminance(a), luminance(b)].sort((x, y) => x - y);
  return (high + 0.05) / (low + 0.05);
}

/** color-mix(in srgb, a share, b), as a hex colour. */
export const mix = (a, b, share) => `#${rgb(a)
  .map((v, i) => Math.round(v * share + rgb(b)[i] * (1 - share)).toString(16).padStart(2, '0')).join('')}`;
