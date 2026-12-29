/**
 * Tissue look: what makes muscle and bone surfaces look like tissue instead of flat plastic.
 *
 *  stage 1  tendons on muscles and joint cartilage on bones, plus a slight per-muscle colour variation so that
 *           neighbouring muscles can be told apart
 *  stage 2  baked creases and hollows (darker where structures meet), a bone surface texture (colour variation,
 *           sparse pores) and spongy bone on bone cut faces
 *  stage 3  muscle fibres (a plain texture for ring-shaped and complex muscles)
 *
 * Tendons and cartilage come from the source: Z-Anatomy assigns them as a second material on some faces. The
 * pipeline keeps them as the `_TISSUE` vertex attribute of the muscular and skeletal chunks
 * (pipeline/blender/export.py; R = tendon, G = cartilage, B = baked occlusion, A reserved), read here as `tissue`.
 * Nothing is estimated, except the aponeuroses of the flat abdominal muscles (rectusWindow.ts): any other muscle
 * without marked tendon faces has zeros and stays fully red. Fibre directions come
 * from the pipeline as well (node extras "fibre": the two ends the fibres run between, pipeline/blender/shading.py).
 *
 * Off switches: TISSUE_LOOK (everything), SURFACE_DETAIL (stages 2 + 3), MUSCLE_FIBRES (stage 3). To compare in the
 * browser, open the app with `?look=plain` (source colours only) or `?look=1|2|3` (up to that stage), or `?look=lite` (as
 * on phones). The textures
 * of stages 2 and 3 are left out on weak devices unless a stage is asked for explicitly with `?look=`.
 */
import { Color, SRGBColorSpace } from 'three';
import type { HSL } from 'three';
import type { Structure } from '@/contract';
import { fragile, limitedGpu } from './deviceGuard';

export const TISSUE_LOOK = true;
export const SURFACE_DETAIL = true;
export const MUSCLE_FIBRES = true;

export interface Look {
  /** Stage 1: tendons, cartilage, muscle colour variation. Without it the decoder drops `tissue`. */
  tissue: boolean;
  /** Stage 2: baked creases and hollows (_TISSUE B). */
  occlusion: boolean;
  /** Stage 2: bone surface texture and spongy bone on cut faces. */
  bone: boolean;
  /** Stage 3: muscle fibres. */
  fibres: boolean;
  /** Phones, tablets and small built-in GPUs: baked fibres and fewer texture lookups. */
  lite: boolean;
}

/**
 * Weak device: little memory or few cores (Android exposes deviceMemory; iPhones have ≥ 6 cores). Their GPUs have
 * no headroom for the per-pixel texture lookups of stages 2 and 3.
 */
export function weakDevice(): boolean {
  if (typeof navigator === 'undefined') return false;
  const memory = (navigator as Navigator & { deviceMemory?: number }).deviceMemory;
  if (memory !== undefined && memory < 4) return true;
  const cores = navigator.hardwareConcurrency;
  return cores > 0 && cores < 4;
}

let current: Look | null = null;

/** The look for this session (fixed on first use so every chunk is drawn the same way). */
export function look(): Look {
  if (current) return current;
  const param =
    typeof window !== 'undefined' ? new URLSearchParams(window.location.search).get('look') : null;
  const asked =
    param === 'plain'
      ? 0
      : param === 'lite'
        ? 3
        : param === '1' || param === '2' || param === '3'
          ? Number(param)
          : null;
  // highest stage the switches allow
  const max = !TISSUE_LOOK ? 0 : !SURFACE_DETAIL ? 1 : !MUSCLE_FIBRES ? 2 : 3;
  const stage = Math.min(asked ?? max, max);
  const textures = asked !== null || !(weakDevice() || fragile());
  current = {
    tissue: stage >= 1,
    occlusion: stage >= 2,
    bone: stage >= 2 && textures,
    fibres: stage >= 3 && textures,
    lite: param === 'lite' || (asked === null && limitedGpu()),
  };
  return current;
}

/** Forget the session look (tests change the URL). */
export function resetLook(): void {
  current = null;
}

export function tissueLookEnabled(): boolean {
  return look().tissue;
}

/**
 * Surface of the marked faces (sRGB colour). `mix` is how far the displayed structure colour moves towards it,
 * so selection and quiz tints still show faintly on tendons. Lower roughness = smoother, glossier highlight
 * (materials.ts uses 0.55 for everything but muscle).
 */
export const TENDON = { color: '#dfcbb8', mix: 0.9, roughness: 0.4 };
export const CARTILAGE = { color: '#c3ced6', mix: 0.85, roughness: 0.3 };
/**
 * smoothstep range over the attribute. 0.5 is the material border of the source faces; border vertices lie at
 * ≈ 0.33–0.67 depending on the triangulation, so a narrow range turns the border into jagged spikes.
 */
export const TISSUE_EDGE: [number, number] = [0, 1];

/** Muscle belly: `pale` = connective tissue between the fibres; a moist, slightly glossy surface. */
export const MUSCLE = { pale: '#d9a08e', roughness: 0.46 };

/** Fascia over the muscles: `mix` of the pale colour at the silhouette, falling off with `power`. */
export const SHEEN = { color: '#d8a596', mix: 0.38, power: 2.6 };

/**
 * Baked occlusion (stage 2): colour factor (linear RGB) of a fully occluded point — creases in muscle turn deep red,
 * hollows in bone brown. `sheathed` scales it inside the rectus sheath (materials.ts). `specular` also dims highlights in
 * creases. The pipeline maps its occlusion so that open surfaces are exactly 0 and stores it in `steps` steps
 * (_TISSUE B = 0..31, pipeline/blender/shading.py OCCLUSION_STEPS).
 */
export const OCCLUSION: {
  muscle: readonly [number, number, number];
  bone: readonly [number, number, number];
  sheathed: number;
  specular: number;
  steps: number;
} = { muscle: [0.42, 0.27, 0.25], bone: [0.46, 0.36, 0.25], sheathed: 0.15, specular: 0.8, steps: 31 };

/**
 * Surface texture (stages 2 + 3) from one small tileable 3D noise texture (detailNoise.ts: 8 noise cells per
 * repeat). Lengths in metres. Detail fades out between DETAIL_FADE noise cells per pixel (zoomed out it would only
 * shimmer).
 */
export const DETAIL_FADE: [number, number] = [0.3, 0.7];

/**
 * Bone surface. Pores: dark pits where the cellular noise is below `pores` cells — at 0.24 about 5 % of the
 * surface; more or darker and bone starts to look like pumice. `depth` is the bump height (pits, grain).
 */
export const BONE_SURFACE = {
  period: 0.008,
  pores: 0.24,
  poreDarken: 0.2,
  grain: 0.07,
  depth: 0.00008,
  /** Large, soft colour variation: brightness ± blotch, yellower/greyer ± warmth. */
  blotchPeriod: 0.07,
  blotch: 0.1,
  warmth: 0.07,
  /** Medium scale, visible at normal zoom: uneven surface, brightness ± mid and brownish stains. */
  midPeriod: 0.03,
  mid: 0.045,
  midDepth: 0.00022,
  stain: '#cdb594',
  stainMix: 0.45,
};

/**
 * Spongy bone on cut faces: pale trabeculae (cellular-noise borders below `wall` cells) around darker marrow
 * spaces tinted towards `marrow`.
 */
export const SPONGY = {
  period: 0.018,
  wall: 0.16,
  soft: 0.08,
  marrow: '#a0614a',
  marrowMix: 0.35,
  marrowShade: 0.62,
};

/**
 * Muscle fibres. The pipeline gives each muscle the two ends its fibres run between; every fibre is a circular
 * arc through both (a spindle: fibres bulge in the belly and converge into the tendons; fan-shaped muscles get a
 * far-away second end so their fibres fan out from the apex). The shader averages the noise along that direction
 * (`samples` steps of `step` noise cells), which draws streaks along the fibres. Muscles without ends (ring-shaped
 * and complex ones, connective tissue) get a faint `plain` texture.
 */
export const FIBRES = {
  period: 0.009,
  samples: 7,
  step: 0.85,
  /** Averaging flattens the noise; this brings its contrast back. */
  gain: 2.5,
  /** Fibre bundles: the same noise at this fraction of the frequency (wider streaks). */
  bundle: 0.3,
  /** Strength of bundles and fibres. */
  weights: [0.85, 1.0] as [number, number],
  /** Mix towards MUSCLE.pale in pale streaks, darkening in dark ones, and darkening on tendons. */
  pale: 0.36,
  dark: 0.42,
  tendonGrain: 0.16,
  /** How far the streaks push the tendon border. */
  feather: 1.5,
  depth: 0.00012,
  plain: { contrast: 0.22 },
};

/**
 * Display colours. The source uses signal colours (orange muscles, mint ligaments, cyan bursae, neon lymph nodes);
 * the viewer draws natural tissue tones like the established anatomy atlases, keeping the teaching conventions
 * (red arteries, blue veins, yellow nerves, green lymph nodes). Per system, by exact source colour; anything not
 * listed keeps the source colour.
 */
export const BONE_COLOR = '#d6cab5';
const CARTILAGE_TISSUE = '#c6cbca';
const LIGAMENT = '#ddd3c0';
const FASCIA = '#cfc8bd';
const TOOTH = '#ece5d6';
const SKIN = '#d09f88';
export const PALETTE: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  muscular: {
    '#e76e57': '#9c453a', // muscle
    '#f7e8e7': '#dfcbb8', // tendons
    '#e7fffc': LIGAMENT, // retinacula, linea alba
    '#b8dde7': FASCIA,
    '#c5b5e7': '#c6c6c8', // tendon sheaths
    '#23bacd': '#a7bfca', // bursae
    '#d9cec7': CARTILAGE_TISSUE,
  },
  skeletal: { '#e7c397': BONE_COLOR, '#d9cec7': CARTILAGE_TISSUE, '#e2ccc6': TOOTH, '#d4ccb6': TOOTH },
  // One skin tone: the source paints the ears and the skin of the toes in a second one.
  regions: {
    '#dd9788': SKIN,
    '#ca9679': SKIN,
    '#e7fffc': '#d4a792', // skin around the nails
    '#c08a74': '#b67866', // areola
    '#b27464': '#a5645a', // nipple
  },
  joints: { '#e7fffc': LIGAMENT, '#d9cec7': CARTILAGE_TISSUE, '#c5b5e7': '#cbc7c6', '#d3ac59': '#d9b765' },
  cardiovascular: {
    '#e56f6f': '#cf3f37', // arteries
    '#7873e5': '#5b80c8', // veins
    '#a783e5': '#7d7ac6', // pulmonary arteries
    '#e58597': '#d4606a', // pulmonary veins
    '#e76e57': '#9c3b31', // heart muscle
    '#d9cec7': LIGAMENT, // valves
    '#e7fffc': LIGAMENT,
  },
  lymphoid: { '#62ff2b': '#7da653', '#e78c66': '#cf9a80', '#572900': '#6b2b30' },
  nervous: { '#fbecc3': '#e6cf86', '#e7c397': BONE_COLOR },
  visceral: {
    '#572900': '#74352a', // liver, kidneys
    '#e78c66': '#d69c79', // glands
    '#e78c8c': '#cf8f82', // bowel
    '#e7a39d': '#d59b95', // lungs
    '#e7fffc': LIGAMENT,
    '#d9cec7': CARTILAGE_TISSUE,
    '#b8dde7': FASCIA,
    '#cca7ce': '#cbb3bd', // bronchi
    '#e79f4e': '#d3b070', // omenta
    '#6d984e': '#5f7f45', // gallbladder
  },
};

/**
 * Per-structure colour offset in the muscular system, seeded by the English name (= the Blender object name without
 * its .l/.r suffix, so left and right match): hue ± hueDegrees, sRGB brightness × (1 ± brightness). Brightness
 * scales the RGB values rather than the HSL lightness, which would saturate pale structures (e.g. the near-white
 * linea alba turns cyan).
 */
export const MUSCLE_VARIATION = { system: 'muscular', hueDegrees: 2.5, brightness: 0.09 };

/** 32-bit FNV-1a with a murmur3 finalizer (well mixed low and high halves). */
function hash32(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193);
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return h >>> 0;
}

const _c = new Color();
const _hsl: HSL = { h: 0, s: 0, l: 0 };
const _rgb = { r: 0, g: 0, b: 0 };

/** sRGB hex with the deterministic offset for `seed` (hue in degrees, brightness relative). */
export function variedColor(
  hex: string,
  seed: string,
  { hueDegrees, brightness } = MUSCLE_VARIATION,
): string {
  const h = hash32(seed);
  const a = ((h & 0xffff) / 0xffff) * 2 - 1;
  const b = ((h >>> 16) / 0xffff) * 2 - 1;
  _c.set(hex).getHSL(_hsl, SRGBColorSpace);
  _c.setHSL((_hsl.h + (a * hueDegrees) / 360 + 1) % 1, _hsl.s, _hsl.l, SRGBColorSpace);
  _c.getRGB(_rgb, SRGBColorSpace);
  const k = 1 + b * brightness;
  _c.setRGB(Math.min(1, _rgb.r * k), Math.min(1, _rgb.g * k), Math.min(1, _rgb.b * k), SRGBColorSpace);
  return `#${_c.getHexString()}`;
}

/** Base colour the viewer draws for a structure (sRGB hex). */
export function structureColor(st: Pick<Structure, 'color' | 'system' | 'names' | 'id'>): string {
  if (!tissueLookEnabled() || !st.color) return st.color;
  const color = PALETTE[st.system]?.[st.color] ?? st.color;
  if (st.system !== MUSCLE_VARIATION.system) return color;
  return variedColor(color, st.names?.en ?? st.id);
}

/** Which surface shader a chunk gets (materials.ts): by system, once its geometry carries `tissue`. */
/** 'skin' is 'plain' that also shows its inner side (materials.ts). */
export type SurfaceKind = 'plain' | 'skin' | 'tissue' | 'bone' | 'muscle';

export function surfaceKind(system: string, hasTissue: boolean): SurfaceKind {
  if (system === 'regions') return 'skin';
  if (!hasTissue) return 'plain';
  const l = look();
  if (system === 'skeletal' && (l.occlusion || l.bone)) return 'bone';
  if (system === 'muscular' && (l.occlusion || l.fibres)) return 'muscle';
  return 'tissue';
}
