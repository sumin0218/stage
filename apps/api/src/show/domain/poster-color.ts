// The poster color and the automatic accent color (R47, docs/adr/0009-image-upload.md).
// No Nest, Drizzle or pg here.

// Pixels whose color is too weak, too dark or too light to be an accent are left out.
const minChroma = 0.06;
const minLightness = 0.2;
const maxLightness = 0.97;
// A poster with fewer colored pixels than this is taken as black and white: no color is picked.
const minColoredShare = 0.03;
const bins = 24;

// Accents sit on the dark Underground page and behind dark text, like the preset colors, whose
// OKLCH lightness is 0.69–0.89 and chroma 0.10–0.18.
const lightnessRange = [0.72, 0.86] as const;
const chromaRange = [0.1, 0.18] as const;

// pixels holds RGB triples, as sharp's raw output with three channels. Groups the colored pixels by
// hue, takes the group with the most color, and fits its mean into the accent range. Returns an
// uppercase #RRGGBB, or null for a poster without color.
export function posterColorOf(pixels: Uint8Array): string | null {
  const count = Math.floor(pixels.length / 3);
  if (count === 0) return null;
  const weight = new Array<number>(bins).fill(0);
  const sums = Array.from({ length: bins }, () => ({ lightness: 0, chroma: 0, a: 0, b: 0, pixels: 0 }));
  let colored = 0;
  for (let i = 0; i < count; i++) {
    const [lightness, a, b] = oklab(pixels[i * 3]!, pixels[i * 3 + 1]!, pixels[i * 3 + 2]!);
    const chroma = Math.hypot(a, b);
    if (chroma < minChroma || lightness < minLightness || lightness > maxLightness) continue;
    colored++;
    const bin = Math.floor(((Math.atan2(b, a) / (2 * Math.PI) + 1) % 1) * bins) % bins;
    weight[bin]! += chroma;
    const sum = sums[bin]!;
    sum.lightness += lightness * chroma;
    sum.chroma += chroma * chroma;
    sum.a += a * chroma;
    sum.b += b * chroma;
    sum.pixels++;
  }
  if (colored < count * minColoredShare) return null;

  // A hue near a bin edge falls into two bins, so a bin is judged with half of each neighbor.
  const near = (bin: number, step: number) => (bin + step + bins) % bins;
  let best = 0;
  let bestScore = -1;
  for (let bin = 0; bin < bins; bin++) {
    const score = weight[bin]! + (weight[near(bin, -1)]! + weight[near(bin, 1)]!) / 2;
    if (score > bestScore) [best, bestScore] = [bin, score];
  }
  const total = { weight: 0, lightness: 0, chroma: 0, a: 0, b: 0 };
  for (const bin of [near(best, -1), best, near(best, 1)]) {
    total.weight += weight[bin]!;
    total.lightness += sums[bin]!.lightness;
    total.chroma += sums[bin]!.chroma;
    total.a += sums[bin]!.a;
    total.b += sums[bin]!.b;
  }
  const hue = Math.atan2(total.b, total.a);
  const lightness = clamp(total.lightness / total.weight, ...lightnessRange);
  let chroma = clamp(total.chroma / total.weight, ...chromaRange);
  // Lower the chroma until the color fits in sRGB, keeping its hue and lightness.
  let rgb = srgb(lightness, chroma * Math.cos(hue), chroma * Math.sin(hue));
  while (!rgb.inGamut && chroma > 0) {
    chroma = Math.max(0, chroma - 0.005);
    rgb = srgb(lightness, chroma * Math.cos(hue), chroma * Math.sin(hue));
  }
  return '#' + rgb.channels.map((value) => value.toString(16).padStart(2, '0')).join('').toUpperCase();
}

// R47: the accent is automatic while it is empty or equals the poster color it was taken from. Then a
// new poster brings its color, or none for a poster without color, so the page takes its default color;
// an accent chosen by hand stays.
export function accentAfterPoster(accent: string | null, posterColor: string | null, next: string | null): string | null {
  return accent === null || accent === posterColor ? next : accent;
}

// Removing the poster takes an automatic accent with it, so the page falls back to its default color
// and the next poster sets the accent again.
export function accentAfterPosterRemoved(accent: string | null, posterColor: string | null): string | null {
  return posterColor !== null && accent === posterColor ? null : accent;
}

function clamp(value: number, low: number, high: number): number {
  return Math.min(high, Math.max(low, value));
}

// sRGB to OKLab (Björn Ottosson, 2020).
export function oklab(red: number, green: number, blue: number): [number, number, number] {
  const [r, g, b] = [red, green, blue].map((channel) => {
    const value = channel / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}

function srgb(lightness: number, a: number, b: number): { channels: number[]; inGamut: boolean } {
  const l = (lightness + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (lightness - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (lightness - 0.0894841775 * a - 1.291485548 * b) ** 3;
  const linear = [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ];
  const inGamut = linear.every((value) => value >= -1e-4 && value <= 1 + 1e-4);
  const channels = linear.map((value) => {
    const clipped = Math.min(1, Math.max(0, value));
    const encoded = clipped <= 0.0031308 ? 12.92 * clipped : 1.055 * clipped ** (1 / 2.4) - 0.055;
    return Math.round(encoded * 255);
  });
  return { channels, inGamut };
}
