import Phaser from 'phaser';

export const PALETTE = {
  // Sky stops (dusky lavender zenith -> sunset orange-peach horizon)
  skyZenith: '#282144',
  skyUpper: '#372b57',
  skyMidViolet: '#4f3765',
  skyRose: '#7a466d',
  skyCoral: '#aa596b',
  skyPeach: '#d97861',
  skyOrange: '#ee955e',
  skyApricot: '#f8b46d',
  skyHorizon: '#ffd285',

  // Sun disc (layered on RIGHT)
  sunHaloOuter: '#f7ac68',
  sunHaloInner: '#ffcb77',
  sunRingMid: '#ffe18c',
  sunCore: '#fff3bf',
  sunHotCore: '#fffbe6',

  // Clouds & sky glints
  cloudShadow: '#5e3d6b',
  cloudMid: '#965370',
  cloudWarm: '#df8266',
  cloudRim: '#ffc47d',
  glintSoft: '#cfa6cf',
  glintBright: '#ffe9b8',
  birdSilhouette: '#312046',

  // Far atmospheric skyline (lighter, hazier warm purple)
  farSkyBase: '#784e7c',
  farSkyShade: '#69436e',
  farSkyRim: '#a96e8c',
  farLightWarm: '#d6a4aa',
  farLightPeach: '#c0879e',

  // Viaduct & distant commuter train (clearer silhouette in front of mid skyline)
  viaductStone: '#322247',
  viaductShadow: '#211533',
  viaductHighlight: '#8a5574',
  trainBody: '#19122b',
  trainStripe: '#e8485a',
  trainRoof: '#5a4373',
  trainWindow: '#ffdf85',
  trainWindowHot: '#fff7cc',
  trainHeadlight: '#fff8d6',

  // Mid skyline & poles/wires (medium dusky plum, dimmer pastel windows)
  midSkyBase: '#452e59',
  midSkyShade: '#39254c',
  midSkyRim: '#7c5074',
  midLightAmber: '#b07b82',
  midLightGold: '#c99692',
  midLightTeal: '#6d879e',
  poleDark: '#231836',
  poleRim: '#553d69',
  wireColor: '#37294d',

  // Gap alley mist (below roof horizon)
  gapTop: '#16132b',
  gapMid: '#2f2245',
  gapMist: '#69405d',
  gapWarm: '#9c5a66',

  // Foreground dark ink-navy rooftops
  roofInk: '#0a0f1f',
  roofNavyDeep: '#0e152b',
  roofNavyMid: '#141e3b',
  roofNavyBrick: '#1a274a',
  roofNavyMortar: '#090d1b',
  roofRightRim: '#5c4d6e',
  roofParapetTop: '#f5b878',
  roofParapetBevel: '#9b636f',
  roofParapetShadow: '#070a14',
  roofLedge: '#243259',

  // Windows on foreground facades (toned down so UI, courier & pickups pop)
  winFrame: '#070a16',
  winSill: '#243257',
  winAmberDeep: '#784925',
  winAmberMid: '#9e6632',
  winAmberBright: '#bd8342',
  winAmberCore: '#d9a45b',
  winDim: '#121b33',
  winDimPane: '#192544',

  // Courier character (bright luminous yellow + high-contrast outline/rim)
  ink: '#070a14',
  hair: '#1b2138',
  capRim: '#556799',
  skin: '#f5be98',
  skinShade: '#cc886a',
  jacketHot: '#fff982',
  jacket: '#ffd729',
  jacketShade: '#e09914',
  jacketDeep: '#a65c0a',
  scarfHot: '#ff757d',
  scarf: '#eb2d3e',
  scarfDeep: '#9e1426',
  pants: '#25345e',
  pantsLight: '#3b528c',
  boots: '#151d36',
  sole: '#f0f4ff',

  // Pickups & station & steam
  parcelGold: '#f0b24a',
  parcelTop: '#ffdb80',
  parcelShade: '#a86420',
  parcelRibbon: '#e63946',
  parcelTeal: '#4cc9c0',
  auraGold: '#ffe47a',
  auraCream: '#fff8cf',

  steamIron: '#1b233b',
  steamSteel: '#35446b',
  steamBrass: '#e0a43a',
  hazardYellow: '#f7c625',
  warnRed: '#ff3b4a',
  warnAmber: '#ff9d2e',
  steamCore: '#fffaf0',
  steamMid: '#ffe1c7',
  steamEdge: '#735c7d',

  stationIron: '#161e36',
  stationSteel: '#2b385e',
  stationCanopy: '#4a3552',
  stationCanopyRim: '#f2ad72',
  stationLantern: '#ffcf66',
  stationClock: '#fff3c4',
  stationEmerald: '#44d68c',
} as const;

export function clamp(value: number, min: number, max: number): number {
  return value < min ? min : value > max ? max : value;
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export function lerpHexColor(hexA: string, hexB: string, t: number): string {
  const k = clamp(t, 0, 1);
  const a = parseInt(hexA.slice(1), 16);
  const b = parseInt(hexB.slice(1), 16);
  const r = Math.round(lerp((a >> 16) & 0xff, (b >> 16) & 0xff, k));
  const g = Math.round(lerp((a >> 8) & 0xff, (b >> 8) & 0xff, k));
  const bl = Math.round(lerp(a & 0xff, b & 0xff, k));
  return `#${((1 << 24) | (r << 16) | (g << 8) | bl).toString(16).slice(1)}`;
}

export function hash1i(n: number): number {
  let x = (n | 0) ^ 0x27d4eb2d;
  x = Math.imul(x ^ (x >>> 15), 0x85ebca6b);
  x = Math.imul(x ^ (x >>> 13), 0xc2b2ae35);
  return ((x ^ (x >>> 16)) >>> 0) / 4294967296;
}

export function hash2i(ix: number, iy: number): number {
  return hash1i(Math.imul(ix | 0, 374761393) + Math.imul(iy | 0, 668265263));
}

const BAYER_4X4: readonly (readonly number[])[] = [
  [0, 8, 2, 10],
  [12, 4, 14, 6],
  [3, 11, 1, 9],
  [15, 7, 13, 5],
];

export function bayerThreshold(x: number, y: number): number {
  const row = BAYER_4X4[y & 3] ?? BAYER_4X4[0]!;
  return ((row[x & 3] ?? 0) + 0.5) / 16;
}

export class PixelCanvas {
  readonly ctx: CanvasRenderingContext2D;
  readonly width: number;
  readonly height: number;

  constructor(ctx: CanvasRenderingContext2D, width: number, height: number) {
    this.ctx = ctx;
    this.width = width;
    this.height = height;
    this.ctx.imageSmoothingEnabled = false;
  }

  clear(): void {
    this.ctx.clearRect(0, 0, this.width, this.height);
  }

  px(x: number, y: number, color: string): void {
    this.ctx.fillStyle = color;
    this.ctx.fillRect(Math.round(x), Math.round(y), 1, 1);
  }

  rect(x: number, y: number, w: number, h: number, color: string): void {
    const rw = Math.round(w);
    const rh = Math.round(h);
    if (rw <= 0 || rh <= 0) return;
    this.ctx.fillStyle = color;
    this.ctx.fillRect(Math.round(x), Math.round(y), rw, rh);
  }

  hline(x: number, y: number, w: number, color: string): void {
    this.rect(x, y, w, 1, color);
  }

  vline(x: number, y: number, h: number, color: string): void {
    this.rect(x, y, 1, h, color);
  }

  disc(cx: number, cy: number, radius: number, color: string): void {
    const r = Math.round(radius);
    if (r <= 0) return;
    const r2 = r * r;
    const icx = Math.round(cx);
    const icy = Math.round(cy);
    this.ctx.fillStyle = color;
    for (let dy = -r; dy <= r; dy++) {
      const dxMax = Math.floor(Math.sqrt(r2 - dy * dy));
      this.ctx.fillRect(icx - dxMax, icy + dy, dxMax * 2 + 1, 1);
    }
  }

  drawAscii(
    rows: readonly string[],
    palette: Readonly<Record<string, string>>,
    offsetX = 0,
    offsetY = 0
  ): void {
    for (let y = 0; y < rows.length; y++) {
      const row = rows[y];
      if (!row) continue;
      let runChar = '';
      let runStart = 0;
      for (let x = 0; x <= row.length; x++) {
        const ch = x < row.length ? row.charAt(x) : '.';
        if (ch !== runChar) {
          if (runChar !== '' && runChar !== '.') {
            const color = palette[runChar];
            if (color) {
              this.ctx.fillStyle = color;
              this.ctx.fillRect(offsetX + runStart, offsetY + y, x - runStart, 1);
            }
          }
          runChar = ch;
          runStart = x;
        }
      }
    }
  }
}

export class TextureRegistry {
  private readonly scene: Phaser.Scene;
  private readonly prefix: string;
  private readonly keys = new Set<string>();

  constructor(scene: Phaser.Scene, prefix: string) {
    this.scene = scene;
    this.prefix = prefix;
  }

  key(name: string): string {
    return `${this.prefix}${name}`;
  }

  createCanvas(
    name: string,
    width: number,
    height: number,
    draw: (pc: PixelCanvas) => void
  ): string | null {
    const fullKey = this.key(name);
    if (this.scene.textures.exists(fullKey)) {
      this.scene.textures.remove(fullKey);
      this.keys.delete(fullKey);
    }

    const w = Math.max(1, Math.round(width));
    const h = Math.max(1, Math.round(height));
    const tex = this.scene.textures.createCanvas(fullKey, w, h);
    if (!tex) return null;

    const ctx = tex.getContext();
    const pc = new PixelCanvas(ctx, w, h);
    pc.clear();
    draw(pc);
    tex.refresh();
    tex.setFilter(Phaser.Textures.FilterMode.NEAREST);
    this.keys.add(fullKey);
    return fullKey;
  }

  disposeAll(): void {
    const mgr = this.scene.textures;
    if (!mgr) {
      this.keys.clear();
      return;
    }
    for (const fullKey of this.keys) {
      if (mgr.exists(fullKey)) {
        mgr.remove(fullKey);
      }
    }
    this.keys.clear();
  }
}
