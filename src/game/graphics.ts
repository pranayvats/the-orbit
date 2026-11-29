export const GRAPHICS_PRESETS = ['auto', 'low', 'medium', 'high', 'ultra'] as const;
export type GraphicsPreset = typeof GRAPHICS_PRESETS[number];
export type GraphicsTier = Exclude<GraphicsPreset, 'auto'>;

export const GRAPHICS_QUALITY = {
  low: { soloScale: 0.75, splitScale: 0.58, pixelRatioCap: 1, particles: 10, textureWidth: 1024, glare: false, shadows: false },
  medium: { soloScale: 1, splitScale: 0.85, pixelRatioCap: 1, particles: 20, textureWidth: 2048, glare: true, shadows: false },
  high: { soloScale: 1.15, splitScale: 1.15, pixelRatioCap: 1.3, particles: 28, textureWidth: 4096, glare: true, shadows: true },
  ultra: { soloScale: 1.3, splitScale: 1.15, pixelRatioCap: 1.5, particles: 28, textureWidth: 4096, glare: true, shadows: true },
} as const;

const STORAGE_KEY = 'orbit.graphics';

export function readGraphicsPreset(): GraphicsPreset {
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    if (GRAPHICS_PRESETS.some((preset) => preset === stored)) {
      return stored as GraphicsPreset;
    }
  } catch {
    // Storage can be blocked without affecting gameplay.
  }
  return 'auto';
}

export function saveGraphicsPreset(preset: GraphicsPreset) {
  try {
    localStorage.setItem(STORAGE_KEY, preset);
  } catch {
    // Keep the selection for this session.
  }
}
