/**
 * Color the World: original illustrations drawn in code (flat gouache /
 * screen-print style, one consistent 400×300 frame). Every region is a plain
 * SVG shape with a colour index; colours are integer pigment recipes
 * [Red, Yellow, Blue, White, Black] (units) so the displayed swatch is the
 * exact Kubelka–Munk mix the player must reproduce.
 */

export type Recipe = [number, number, number, number, number];

export interface Artwork {
  id: string;
  name: string;
  blurb: string;
  colors: Recipe[];
  /** [colour index, SVG shape markup] painted in order (later shapes sit on top). */
  regions: [number, string][];
  /** Fixed ink details drawn above the colours (outlines, veins, birds…). */
  lines?: string[];
}

// ------------------------------------------------------------ recipes
const C = {
  peach: [1, 1, 0, 4, 0], sunset: [1, 4, 0, 0, 0], navy: [0, 0, 2, 0, 1], blush: [1, 0, 0, 6, 0], lemon: [0, 3, 0, 1, 0],
  leaf: [0, 2, 1, 0, 0], skyb: [0, 0, 1, 5, 0], spring: [0, 3, 1, 2, 0], terra: [3, 2, 1, 0, 0], coral: [3, 1, 0, 2, 0],
  skyPale: [0, 0, 1, 4, 0], rose: [2, 0, 0, 2, 0], lime: [0, 4, 1, 1, 0], sky: [0, 0, 1, 2, 0], butter: [0, 2, 0, 3, 0],
  cream: [1, 2, 0, 5, 0], salmon: [2, 1, 0, 3, 0], rust: [3, 2, 0, 0, 1], pine: [0, 1, 3, 0, 1], clay: [2, 2, 1, 2, 0],
  mint: [0, 1, 1, 4, 0], orange: [1, 2, 0, 0, 0], rasp: [3, 0, 1, 1, 0], indigo: [1, 0, 3, 0, 1], snow: [0, 0, 1, 7, 0],
  teal: [0, 1, 2, 1, 0], dusk: [1, 0, 2, 2, 0], bark: [1, 1, 1, 0, 1], pearl: [0, 0, 0, 6, 1], scarlet: [4, 1, 0, 0, 0],
  lavender: [1, 0, 1, 3, 0], cobalt: [1, 0, 4, 1, 0], paper: [0, 0, 0, 5, 0], darkGreen: [0, 1, 2, 0, 2], jade: [0, 1, 3, 2, 0],
  deepSea: [0, 1, 3, 0, 2], limeP: [0, 5, 1, 2, 0], tanger: [2, 3, 0, 0, 0], pink: [1, 0, 0, 3, 0], warmWhite: [1, 1, 0, 6, 0],
  oliveD: [1, 3, 2, 0, 1], ink: [0, 0, 1, 0, 2], choc: [2, 1, 1, 0, 2], tan: [1, 2, 1, 3, 0], marigold: [1, 5, 0, 0, 0],
  khaki: [1, 3, 1, 3, 0], crimson: [3, 0, 0, 0, 1], seafoam: [0, 2, 1, 5, 0], royal: [0, 0, 3, 1, 0], ash: [0, 0, 0, 2, 1],
  caramel: [2, 3, 1, 0, 0], violet: [2, 0, 3, 0, 0], olive: [1, 3, 1, 0, 0], apricot: [1, 3, 0, 2, 0], ultra: [1, 0, 3, 0, 0],
  peri: [1, 0, 3, 3, 0], ice: [0, 0, 1, 6, 1], umber: [2, 2, 2, 0, 1], fuchsia: [3, 0, 1, 2, 0], mauve: [2, 0, 1, 3, 0],
} satisfies Record<string, number[]>;
const rc = (...names: (keyof typeof C)[]): Recipe[] => names.map((n) => C[n] as unknown as Recipe);

// ------------------------------------------------------------ shape helpers
const r = (x: number, y: number, w: number, h: number, rx = 0) => `<rect x="${x}" y="${y}" width="${w}" height="${h}"${rx ? ` rx="${rx}"` : ''}/>`;
const c = (cx: number, cy: number, rad: number) => `<circle cx="${cx}" cy="${cy}" r="${rad}"/>`;
const e = (cx: number, cy: number, rx: number, ry: number, rot = 0) => `<ellipse cx="${cx}" cy="${cy}" rx="${rx}" ry="${ry}"${rot ? ` transform="rotate(${rot} ${cx} ${cy})"` : ''}/>`;
const p = (d: string) => `<path d="${d}"/>`;
const poly = (pts: string) => `<polygon points="${pts}"/>`;
const BG = r(0, 0, 400, 300);

/** Almond leaf from (x,y) pointing along angle `a` (degrees), length l, width w. */
const leafAt = (x: number, y: number, a: number, l: number, w: number) => {
  const rad = (a * Math.PI) / 180, ca = Math.cos(rad), sa = Math.sin(rad);
  const tx = x + ca * l, ty = y + sa * l;
  const mx = x + ca * l * 0.5, my = y + sa * l * 0.5;
  const nx = -sa * w, ny = ca * w;
  const f = (v: number) => v.toFixed(1);
  return p(`M${f(x)} ${f(y)} Q${f(mx + nx)} ${f(my + ny)} ${f(tx)} ${f(ty)} Q${f(mx - nx)} ${f(my - ny)} ${f(x)} ${f(y)}Z`);
};
const veinAt = (x: number, y: number, a: number, l: number) => {
  const rad = (a * Math.PI) / 180;
  return `M${x} ${y} L${(x + Math.cos(rad) * l * 0.92).toFixed(1)} ${(y + Math.sin(rad) * l * 0.92).toFixed(1)}`;
};
/** Rounded tree crown made of overlapping circles. */
const crown = (cx: number, cy: number, s: number) => p(`M${cx - s} ${cy + s * 0.5} a${s * 0.62} ${s * 0.62} 0 0 1 ${s * 0.2} -${s * 0.95} a${s * 0.7} ${s * 0.7} 0 0 1 ${s * 1.3} -${s * 0.25} a${s * 0.6} ${s * 0.6} 0 0 1 ${s * 0.45} ${s * 1.2}Z`);
const tulip = (x: number, y: number) => p(`M${x - 17} ${y} C${x - 19} ${y + 30} ${x + 19} ${y + 30} ${x + 17} ${y} L${x + 9} ${y + 9} L${x} ${y - 7} L${x - 9} ${y + 9}Z`);
const fish = (x: number, y: number, s: number, flip = false) => {
  const d = flip ? -1 : 1;
  return p(`M${x} ${y} q${14 * s * d} ${-11 * s} ${30 * s * d} 0 q${-16 * s * d} ${11 * s} ${-30 * s * d} 0Z M${x} ${y} l${-9 * s * d} ${-7 * s} v${14 * s}Z`);
};
const roofTri = (x: number, y: number, w: number, h: number) => poly(`${x - 4},${y} ${x + w / 2},${y - h} ${x + w + 4},${y}`);

// ------------------------------------------------------------ artworks (ordered by difficulty)
export const ARTWORKS: Artwork[] = [
  {
    id: 'evening-sea', name: 'Evening Sea', blurb: 'A warm sky, a low sun and a calm sea.',
    colors: rc('peach', 'sunset', 'navy'),
    regions: [[0, BG], [1, c(200, 186, 62)], [2, r(0, 186, 400, 114)], [1, r(146, 204, 108, 5, 2.5)], [1, r(166, 221, 68, 4, 2)], [1, r(184, 236, 32, 3, 1.5)]],
    lines: ['M92 74 q8 -8 16 0 q8 -8 16 0', 'M258 56 q6 -6 12 0 q6 -6 12 0', 'M300 92 q5 -5 10 0 q5 -5 10 0'],
  },
  {
    id: 'lemon', name: 'Lemon', blurb: 'A single lemon with two fresh leaves.',
    colors: rc('blush', 'lemon', 'leaf'),
    regions: [[0, BG], [2, leafAt(214, 112, -24, 118, 28)], [2, leafAt(206, 112, -100, 88, 20)], [1, e(186, 176, 104, 70, -16)], [1, e(286, 146, 18, 13, -16)]],
    lines: [veinAt(214, 112, -24, 118), veinAt(206, 112, -100, 88), 'M120 168 q20 -26 58 -34'],
  },
  {
    id: 'cactus', name: 'Window Cactus', blurb: 'A potted cactus in bloom against a pale sky.',
    colors: rc('skyb', 'spring', 'terra', 'coral'),
    regions: [
      [0, BG],
      [1, r(170, 92, 60, 160, 30)],
      [1, p('M174 176 H142 a16 16 0 0 1 -16 -16 V122 a14 14 0 0 1 28 0 V150 H174Z')],
      [1, p('M226 196 H260 a16 16 0 0 0 16 -16 V142 a14 14 0 0 0 -28 0 V170 H226Z')],
      [2, p('M152 236 H248 L236 296 H164Z')], [2, r(142, 226, 116, 18, 4)],
      [3, c(200, 92, 15)], [3, c(140, 110, 9)], [3, c(262, 130, 9)],
    ],
    lines: ['M200 112 V226', 'M186 116 V226', 'M214 116 V226', 'M0 256 H142', 'M258 256 H400'],
  },
  {
    id: 'tulips', name: 'Tulip Field', blurb: 'Rows of spring tulips on rolling hills.',
    colors: rc('skyPale', 'rose', 'leaf', 'lime'),
    regions: [
      [0, BG], [3, p('M0 196 Q120 150 230 188 T400 176 V300 H0Z')],
      ...[70, 140, 210, 280, 340].flatMap((x, k): [number, string][] => [[2, r(x - 3, 150 + (k % 2) * 14, 6, 160, 3)], [2, leafAt(x, 268, k % 2 ? -60 : -120, 52, 11)]]),
      ...[70, 140, 210, 280, 340].map((x, k): [number, string] => [1, tulip(x, 132 + (k % 2) * 14)]),
      [3, p('M0 262 Q200 232 400 266 V300 H0Z')],
    ],
  },
  {
    id: 'dunes', name: 'Desert Dunes', blurb: 'Layered dunes under a midday sun.',
    colors: rc('sky', 'butter', 'cream', 'salmon', 'rust'),
    regions: [
      [0, BG], [1, c(300, 78, 34)],
      [2, p('M0 170 Q90 120 190 160 T400 140 V300 H0Z')],
      [3, p('M0 214 Q120 160 250 204 T400 196 V300 H0Z')],
      [4, p('M0 258 Q150 214 300 250 T400 246 V300 H0Z')],
    ],
    lines: ['M40 120 h40', 'M60 132 h52', 'M318 160 q-30 10 -60 4', 'M120 236 q30 -10 60 -2'],
  },
  {
    id: 'monstera', name: 'Tropical Plant', blurb: 'A monstera in a terracotta pot by a warm wall.',
    colors: rc('peach', 'pine', 'leaf', 'terra', 'clay'),
    regions: [
      [0, BG], [4, r(0, 252, 400, 48)],
      [1, p('M200 220 C120 210 92 140 120 100 C150 120 190 160 200 220Z')],
      [2, p('M204 214 C220 130 280 96 330 108 C320 160 270 210 204 214Z')],
      [1, p('M198 206 C180 130 190 60 236 34 C252 90 236 160 198 206Z')],
      [2, p('M196 222 C150 190 80 196 58 226 C100 246 160 240 196 222Z')],
      [3, p('M156 222 H244 L232 286 H168Z')], [3, r(148, 214, 104, 16, 4)],
    ],
    lines: ['M200 220 C170 180 140 140 120 100', 'M204 214 C250 170 290 130 330 108', 'M198 206 C210 150 220 90 236 34', 'M196 222 C150 220 100 222 58 226',
      'M140 160 l-14 8', 'M162 182 l-12 12', 'M260 150 l6 16', 'M290 128 l8 12', 'M214 120 l-14 -4', 'M222 90 l-12 -6'],
  },
  {
    id: 'butterfly', name: 'Butterfly', blurb: 'A monarch-like butterfly resting on a mint field.',
    colors: rc('mint', 'orange', 'rasp', 'lemon', 'indigo'),
    regions: [
      [0, BG],
      [1, p('M196 150 C150 60 70 50 60 100 C52 140 110 160 196 156Z')],
      [1, p('M204 150 C250 60 330 50 340 100 C348 140 290 160 204 156Z')],
      [2, p('M196 158 C140 160 96 190 112 230 C130 260 180 220 196 170Z')],
      [2, p('M204 158 C260 160 304 190 288 230 C270 260 220 220 204 170Z')],
      [3, c(96, 100, 10)], [3, c(130, 86, 7)], [3, c(304, 100, 10)], [3, c(270, 86, 7)], [3, c(134, 214, 8)], [3, c(266, 214, 8)],
      [4, e(200, 160, 8, 46)], [4, c(200, 110, 9)],
    ],
    lines: ['M196 104 q-14 -34 -34 -44', 'M204 104 q14 -34 34 -44', 'M196 152 C160 120 120 100 80 98', 'M204 152 C240 120 280 100 320 98'],
  },
  {
    id: 'balloons', name: 'Hot-Air Balloons', blurb: 'Two balloons drifting between clouds.',
    colors: rc('sky', 'snow', 'coral', 'lemon', 'teal', 'terra'),
    regions: [
      [0, BG], [1, p('M40 110 a22 22 0 0 1 40 -12 a26 26 0 0 1 48 8 a18 18 0 0 1 4 30 H44 a16 16 0 0 1 -4 -26Z')],
      [1, p('M260 210 a20 20 0 0 1 36 -10 a24 24 0 0 1 44 8 a16 16 0 0 1 2 28 H262 a14 14 0 0 1 -2 -26Z')],
      [2, p('M150 150 C96 140 96 50 150 40 C204 50 204 140 150 150Z')],
      [3, p('M150 150 C130 140 126 50 150 40 C174 50 170 140 150 150Z')],
      [4, p('M290 110 C254 104 254 44 290 38 C326 44 326 104 290 110Z')],
      [3, p('M290 110 C278 104 276 44 290 38 C304 44 302 104 290 110Z')],
      [5, r(138, 170, 24, 18, 3)], [5, r(282, 124, 16, 12, 2)],
    ],
    lines: ['M136 148 L140 170', 'M164 148 L160 170', 'M282 108 L284 124', 'M298 108 L296 124'],
  },
  {
    id: 'lighthouse', name: 'Lighthouse', blurb: 'A striped lighthouse on dark rocks at dusk.',
    colors: rc('dusk', 'navy', 'bark', 'pearl', 'scarlet', 'butter'),
    regions: [
      [0, BG], [5, poly('214,92 400,40 400,120')], [5, poly('186,92 0,50 0,124')],
      [1, r(0, 210, 400, 90)],
      [2, p('M120 300 C120 240 160 214 220 212 C280 214 316 240 330 300Z')],
      [3, poly('180,220 220,220 212,104 188,104')],
      [4, poly('183,190 217,190 215,166 185,166')], [4, poly('186,142 214,142 213,124 187,124')],
      [4, r(182, 80, 36, 12, 3)], [5, r(188, 92, 24, 14)],
    ],
    lines: ['M186 92 V106 M214 92 V106', 'M30 240 h40 M300 260 h50 M80 270 h30'],
  },
  {
    id: 'mountains', name: 'Mountain Lake', blurb: 'Snow peaks, a dark forest and a green meadow.',
    colors: rc('skyb', 'lavender', 'cobalt', 'paper', 'darkGreen', 'spring'),
    regions: [
      [0, BG],
      [1, poly('0,190 70,110 130,160 200,90 280,150 340,100 400,150 400,220 0,220')],
      [2, poly('40,230 160,70 290,230')], [2, poly('200,230 300,110 400,210 400,230')],
      [3, poly('160,70 136,102 150,98 160,110 172,98 186,104')], [3, poly('300,110 284,130 296,128 304,136 312,128 318,130')],
      [4, p('M0 240 l14 -40 l14 40 l14 -50 l14 50 l14 -36 l14 36 l14 -46 l14 46 l14 -40 l14 40 l14 -44 l14 44 l14 -38 l14 38 l14 -48 l14 48 l14 -40 l14 40 l14 -46 l14 46 l14 -36 l14 36 l14 -44 l14 44 l14 -40 l14 40 l14 -48 l14 48 l14 -40 l14 40 l14 -42 l14 42 V260 H0Z')],
      [5, p('M0 252 Q200 236 400 254 V300 H0Z')],
    ],
  },
  {
    id: 'koi', name: 'Koi Pond', blurb: 'Two koi gliding past lily pads and a lotus.',
    colors: rc('jade', 'deepSea', 'limeP', 'tanger', 'paper', 'pink'),
    regions: [
      [0, BG], [1, e(110, 220, 90, 40, -8)], [1, e(320, 70, 80, 34, 10)],
      [2, p('M70 80 a46 46 0 1 0 40 -20 L84 96Z')], [2, p('M300 210 a40 40 0 1 0 30 -24 L310 222Z')], [2, p('M250 250 a26 26 0 1 0 20 -16 L258 260Z')],
      [3, p('M160 150 C190 120 250 120 270 140 C250 160 190 170 160 150Z M160 150 l-22 -16 l6 18 l-6 18Z')],
      [4, e(226, 138, 12, 7, -10)], [4, e(200, 152, 9, 5, 8)],
      [3, p('M240 216 C214 196 170 196 154 212 C170 230 214 234 240 216Z M240 216 l20 -14 l-4 16 l4 16Z')],
      [4, e(180, 216, 10, 6, 6)],
      [5, p('M300 214 l-12 -26 l12 8 l12 -8Z')], [5, p('M300 214 l-24 -14 l16 -2Z')], [5, p('M300 214 l24 -14 l-16 -2Z')],
    ],
    lines: ['M60 160 q20 -6 40 0', 'M300 150 q18 -6 36 0', 'M120 270 q16 -5 32 0'],
  },
  {
    id: 'fox', name: 'Meadow Fox', blurb: 'A red fox sitting quietly at the edge of a wood.',
    colors: rc('warmWhite', 'oliveD', 'rust', 'paper', 'ink', 'choc', 'tan'),
    regions: [
      [0, BG], [1, p('M0 190 Q100 140 200 176 T400 160 V300 H0Z')],
      [5, r(46, 60, 16, 150)], [5, r(330, 70, 14, 130)],
      [1, crown(54, 70, 52)], [1, crown(338, 80, 46)],
      [6, p('M0 236 Q200 212 400 240 V300 H0Z')],
      [2, p('M250 250 C320 250 330 196 296 190 C318 214 300 236 260 236Z')],
      [2, p('M160 254 C150 200 160 160 196 150 C232 160 244 200 236 254Z')],
      [2, p('M172 152 L176 104 L196 126 L216 104 L220 152 C210 166 182 166 172 152Z')],
      [3, p('M180 150 C190 168 202 168 212 150 L210 214 C200 226 192 226 182 214Z')],
      [3, p('M296 196 C312 204 314 222 302 232 C312 214 306 204 296 196Z')],
      [4, poly('176,104 184,114 178,122')], [4, poly('216,104 208,114 214,122')], [4, c(196, 156, 4)],
      [4, r(176, 244, 12, 12, 4)], [4, r(212, 244, 12, 12, 4)],
    ],
    lines: ['M186 138 h4 M202 138 h4'],
  },
  {
    id: 'autumn-forest', name: 'Autumn Forest', blurb: 'Golden and crimson trees along a quiet path.',
    colors: rc('skyb', 'marigold', 'tanger', 'lemon', 'choc', 'khaki', 'crimson'),
    regions: [
      [0, BG], [5, r(0, 220, 400, 80)],
      [4, r(56, 140, 14, 100)], [4, r(150, 120, 16, 110)], [4, r(246, 136, 14, 100)], [4, r(330, 116, 16, 116)],
      [1, crown(62, 140, 52)], [6, crown(158, 120, 58)], [3, crown(252, 136, 50)], [2, crown(338, 116, 56)],
      [2, crown(110, 196, 30)], [3, crown(300, 200, 26)],
      [5, p('M170 300 C190 260 210 240 230 220 L250 220 C240 250 240 270 250 300Z')],
    ],
    lines: ['M14 260 l10 -4 M90 280 l12 -5 M320 270 l10 4 M360 288 l12 -4'],
  },
  {
    id: 'parrot', name: 'Parrot', blurb: 'A scarlet parrot perched among broad leaves.',
    colors: rc('seafoam', 'leaf', 'scarlet', 'royal', 'lemon', 'ash', 'choc'),
    regions: [
      [0, BG],
      [1, leafAt(0, 40, 20, 150, 30)], [1, leafAt(400, 60, 170, 160, 32)], [1, leafAt(20, 300, -40, 140, 28)], [1, leafAt(400, 280, -150, 130, 26)],
      [6, p('M60 218 L360 196 L362 208 L62 230Z')],
      [2, p('M180 214 C150 180 160 110 200 92 C236 90 252 130 240 170 C232 196 214 214 180 214Z')],
      [3, p('M196 136 C230 140 250 180 236 214 L204 260 C200 230 190 190 196 136Z')],
      [4, p('M206 160 C222 166 232 184 230 200 C220 190 212 176 206 160Z')],
      [3, p('M210 250 L224 298 L238 296 L226 244Z')],
      [5, p('M194 108 C176 104 166 116 172 132 C176 124 184 120 194 122Z')],
      [5, e(206, 112, 12, 9)],
    ],
    lines: ['M210 108 a3 3 0 1 0 0.1 0', veinAt(0, 40, 20, 150), veinAt(400, 60, 170, 160)],
  },
  {
    id: 'fruit-bowl', name: 'Still Life', blurb: 'A bowl of fruit on a wooden table.',
    colors: rc('snow', 'caramel', 'pearl', 'scarlet', 'marigold', 'violet', 'limeP', 'darkGreen'),
    regions: [
      [0, BG], [1, r(0, 212, 400, 88)],
      [6, p('M262 196 C240 196 236 168 252 156 C246 132 270 120 282 140 C300 150 302 196 262 196Z')],
      [5, c(124, 170, 14)], [5, c(146, 166, 14)], [5, c(134, 150, 14)], [5, c(112, 152, 13)], [5, c(156, 148, 12)], [5, c(126, 132, 12)],
      [4, c(196, 168, 30)], [3, c(166, 186, 28)], [3, c(232, 188, 26)],
      [7, leafAt(200, 138, -60, 34, 9)],
      [2, p('M92 190 H308 C300 236 260 252 200 252 C140 252 100 236 92 190Z')],
    ],
    lines: ['M268 130 l4 -14', 'M200 140 l-2 -10', 'M0 212 H400'],
  },
  {
    id: 'village', name: 'Mediterranean Village', blurb: 'White houses and blue domes above the sea.',
    colors: rc('sky', 'royal', 'paper', 'apricot', 'terra', 'cobalt', 'olive', 'jade'),
    regions: [
      [0, BG], [1, r(0, 150, 400, 60)], [6, p('M0 160 Q60 130 120 150 L120 300 H0Z')],
      [2, r(30, 200, 80, 100)], [3, r(110, 180, 70, 120)], [2, r(180, 170, 90, 130)], [3, r(270, 196, 60, 104)], [2, r(330, 176, 70, 124)],
      [5, p('M200 170 a25 25 0 0 1 50 0Z')], [5, p('M345 176 a20 20 0 0 1 40 0Z')],
      [4, roofTri(110, 180, 70, 22)], [4, roofTri(270, 196, 60, 18)],
      [7, r(60, 250, 20, 50, 10)], [7, r(214, 240, 22, 60, 11)], [7, r(352, 250, 18, 50, 9)],
      [5, r(130, 210, 12, 16, 2)], [5, r(150, 210, 12, 16, 2)], [5, r(290, 222, 10, 14, 2)], [5, r(40, 220, 12, 14, 2)],
    ],
    lines: ['M225 145 v-10 M219 139 h12', 'M365 156 v-8 M360 151 h10', 'M280 168 q8 -6 16 0'],
  },
  {
    id: 'whale', name: 'Blue Whale', blurb: 'A whale passing through shafts of sunlight.',
    colors: rc('royal', 'ultra', 'peri', 'ice', 'butter', 'tanger', 'deepSea', 'tan'),
    regions: [
      [0, BG], [1, p('M0 170 Q200 150 400 176 V300 H0Z')],
      [4, poly('90,0 130,0 70,220 50,220')], [4, poly('230,0 262,0 240,200 216,200')], [4, poly('330,0 356,0 380,180 360,180')],
      [7, p('M0 268 Q120 250 220 266 T400 262 V300 H0Z')],
      [6, p('M40 270 C30 230 50 200 36 170 C60 200 60 240 52 270Z')], [6, p('M330 266 C320 236 340 214 330 190 C354 214 352 244 344 266Z')],
      [2, p('M80 130 C120 90 260 90 300 120 L346 96 L338 130 L350 160 L300 144 C250 180 120 180 80 130Z')],
      [3, p('M96 140 C140 168 240 170 290 146 C240 160 140 160 96 140Z')],
      [2, p('M170 150 L150 186 L190 160Z')],
      [5, fish(250, 220, 0.8)], [5, fish(282, 236, 0.6)], [5, fish(220, 240, 0.7)],
    ],
    lines: ['M104 124 a2.5 2.5 0 1 0 0.1 0', 'M120 150 q40 10 80 8', 'M126 156 q40 10 80 8'],
  },
  {
    id: 'coral-reef', name: 'Coral Reef', blurb: 'Branching corals and bright reef fish.',
    colors: rc('jade', 'cream', 'coral', 'fuchsia', 'marigold', 'royal', 'lemon', 'leaf', 'bark'),
    regions: [
      [0, BG], [1, p('M0 250 Q100 230 200 246 T400 240 V300 H0Z')],
      [8, e(80, 256, 60, 26)], [8, e(330, 262, 56, 22)],
      [7, p('M150 260 C140 210 160 180 150 140 C170 180 174 220 166 260Z')], [7, p('M178 262 C180 220 196 200 192 170 C210 200 204 236 192 262Z')],
      [2, p('M60 244 L54 190 L40 170 L50 166 L62 186 L66 150 L76 150 L74 190 L92 164 L100 170 L80 204 L82 244Z')],
      [3, p('M280 250 C260 220 270 190 290 180 C300 200 286 220 300 240 C306 210 320 196 336 200 C330 224 320 236 318 252Z')],
      [4, e(230, 246, 30, 18)], [4, c(370, 230, 18)],
      [5, fish(120, 100, 1.2)], [5, fish(300, 80, 1)],
      [6, fish(220, 150, 0.9, true)], [6, fish(330, 140, 0.8, true)], [6, fish(70, 120, 0.7)],
    ],
    lines: ['M230 236 v20 M218 240 v14 M242 240 v14', 'M370 222 v16 M362 226 v10 M378 226 v10', 'M250 40 a4 4 0 1 0 0.1 0 M262 24 a3 3 0 1 0 0.1 0'],
  },
  {
    id: 'ocean-floor', name: 'Ocean Floor', blurb: 'Kelp, jellyfish and a starfish in the deep.',
    colors: rc('cobalt', 'indigo', 'tan', 'umber', 'darkGreen', 'olive', 'pink', 'tanger', 'warmWhite', 'rasp'),
    regions: [
      [0, BG], [1, r(0, 0, 400, 90)], [1, p('M0 90 Q200 120 400 90 V0 H0Z')],
      [2, p('M0 252 Q120 232 240 250 T400 246 V300 H0Z')],
      [3, e(320, 250, 50, 24)], [3, e(60, 262, 40, 18)],
      [4, p('M110 262 C90 200 130 160 110 90 C140 150 130 210 126 262Z')], [5, p('M140 264 C140 210 160 170 150 120 C174 170 166 220 154 264Z')],
      [4, p('M360 236 C350 190 370 160 362 120 C384 160 380 200 372 236Z')],
      [6, p('M220 110 a34 26 0 0 1 68 0 Z')], [6, p('M60 70 a22 18 0 0 1 44 0 Z')],
      [7, p('M240 270 l8 -20 l8 20 l20 2 l-16 12 l6 20 l-18 -12 l-18 12 l6 -20 l-16 -12Z')],
      [8, p('M170 276 a18 14 0 0 1 36 0Z')],
      [9, p('M300 232 c-6 -16 6 -24 10 -10 c2 -16 16 -14 12 2 c10 -8 18 4 6 12Z')],
    ],
    lines: ['M230 112 q-4 30 4 50 M246 112 q4 30 -2 56 M262 112 q-4 30 4 46 M276 112 q4 20 -2 40', 'M70 72 q-2 20 2 34 M82 72 q2 22 -2 40 M94 72 q-2 18 2 30', 'M176 276 l6 -10 M188 276 v-12 M200 276 l-6 -10'],
  },
  {
    id: 'kyoto-street', name: 'Lantern Street', blurb: 'An evening street of wooden houses and paper lanterns.',
    colors: rc('mauve', 'choc', 'terra', 'ink', 'scarlet', 'butter', 'ash', 'jade', 'pink', 'apricot'),
    regions: [
      [0, BG], [6, poly('150,300 250,300 214,160 186,160')],
      [1, r(0, 120, 150, 180)], [2, r(250, 110, 150, 190)],
      [3, poly('-10,126 170,126 150,96 10,96')], [3, poly('230,116 410,116 390,84 250,84')],
      [9, r(20, 160, 40, 50)], [9, r(80, 160, 40, 50)], [9, r(280, 150, 40, 50)], [9, r(340, 150, 40, 50)],
      [7, r(120, 220, 22, 70)], [7, r(258, 216, 22, 74)],
      [8, crown(200, 106, 46)], [8, crown(164, 120, 24)], [8, crown(240, 114, 22)],
      [4, e(40, 138, 12, 16)], [4, e(110, 138, 12, 16)], [4, e(290, 132, 12, 16)], [4, e(360, 132, 12, 16)],
      [5, c(200, 40, 16)],
    ],
    lines: ['M40 122 v-4 M110 122 v-4 M290 116 v-4 M360 116 v-4', 'M28 138 h24 M98 138 h24 M278 132 h24 M348 132 h24', 'M40 160 v50 M100 160 v50 M300 150 v50 M360 150 v50', 'M200 150 v-30'],
  },
  {
    id: 'rainforest', name: 'Rainforest', blurb: 'A toucan in a layered, misty rainforest.',
    colors: rc('snow', 'darkGreen', 'leaf', 'limeP', 'oliveD', 'choc', 'royal', 'jade', 'marigold', 'ink', 'fuchsia', 'pearl'),
    regions: [
      [0, BG], [11, p('M0 120 Q200 90 400 124 V170 H0Z')],
      [1, p('M0 0 H400 V60 Q340 90 280 64 Q220 100 160 70 Q100 100 40 66 Q20 80 0 70Z')],
      [5, r(60, 40, 22, 260)], [5, r(318, 50, 20, 250)],
      [6, p('M0 236 Q120 214 200 232 T400 226 V266 Q260 250 200 262 T0 262Z')],
      [4, leafAt(0, 300, -30, 140, 30)], [4, leafAt(400, 300, -150, 140, 30)],
      [2, leafAt(80, 160, -10, 110, 24)], [3, leafAt(330, 170, 190, 110, 24)], [2, leafAt(84, 200, 30, 90, 20)], [3, leafAt(320, 210, 150, 90, 20)],
      [7, leafAt(150, 300, -80, 70, 16)], [7, leafAt(250, 300, -100, 70, 16)],
      [5, p('M140 150 L290 140 L292 150 L142 160Z')],
      [9, p('M190 146 C170 120 180 80 206 74 C232 76 238 110 226 146Z')],
      [11, p('M204 86 C214 84 222 92 222 104 C214 110 206 106 202 98Z')],
      [8, p('M222 92 C250 86 270 96 274 108 C256 108 236 106 222 104Z')],
      [10, c(84, 234, 12)], [10, c(330, 226, 10)],
    ],
    lines: [veinAt(80, 160, -10, 110), veinAt(330, 170, 190, 110), 'M212 94 a2.5 2.5 0 1 0 0.1 0', 'M222 104 L274 108'],
  },
  {
    id: 'harbor-dawn', name: 'Harbor at Dawn', blurb: 'Boats resting in a quiet harbor as the sun comes up.',
    colors: rc('peach', 'butter', 'sky', 'navy', 'paper', 'scarlet', 'cobalt', 'umber', 'tan', 'lavender', 'teal'),
    regions: [
      [0, BG], [1, c(300, 120, 34)], [9, p('M0 150 Q60 110 120 140 Q180 100 240 150 Z')],
      [2, r(0, 150, 400, 150)], [3, p('M0 220 Q100 210 200 222 T400 218 V300 H0Z')],
      [8, p('M0 150 H90 V200 H0Z')], [7, r(0, 196, 110, 10)], [7, r(10, 206, 8, 40)], [7, r(80, 206, 8, 40)],
      [4, p('M150 196 H250 L236 214 H164Z')], [5, poly('200,196 200,130 240,190')], [4, poly('196,196 196,146 168,190')],
      [6, p('M280 236 H360 L348 252 H292Z')], [10, poly('320,236 320,190 346,232')],
      [5, r(20, 160, 14, 14, 2)], [6, r(50, 160, 14, 14, 2)],
      [1, r(270, 160, 60, 3, 1.5)], [1, r(284, 170, 36, 3, 1.5)],
    ],
    lines: ['M200 196 V126', 'M320 236 V186', 'M140 92 q6 -6 12 0 q6 -6 12 0', 'M170 74 q5 -5 10 0 q5 -5 10 0'],
  },
];

export const ARTWORK_COUNT = ARTWORKS.length;

export function artworkById(id: string): Artwork | undefined {
  return ARTWORKS.find((a) => a.id === id);
}
