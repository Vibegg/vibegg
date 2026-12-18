import Phaser from 'phaser';
import {
  PALETTE,
  TextureRegistry,
  clamp,
  hash1i,
  hash2i,
  lerpHexColor,
} from './palette';

const SKY_STOPS: readonly string[] = [
  PALETTE.skyZenith,
  PALETTE.skyUpper,
  PALETTE.skyMidViolet,
  PALETTE.skyRose,
  PALETTE.skyCoral,
  PALETTE.skyPeach,
  PALETTE.skyOrange,
  PALETTE.skyApricot,
  PALETTE.skyHorizon,
];

interface BirdActor {
  readonly baseXFrac: number;
  readonly baseYFrac: number;
  readonly speedPx: number;
  readonly bobAmp: number;
  readonly phase: number;
  readonly flapRate: number;
  readonly scaleMul: number;
}

const BIRDS: readonly BirdActor[] = [
  { baseXFrac: 0.14, baseYFrac: 0.34, speedPx: 14, bobAmp: 4, phase: 0.2, flapRate: 4.5, scaleMul: 1.0 },
  { baseXFrac: 0.19, baseYFrac: 0.37, speedPx: 13, bobAmp: 3, phase: 1.4, flapRate: 4.8, scaleMul: 0.85 },
  { baseXFrac: 0.23, baseYFrac: 0.32, speedPx: 15, bobAmp: 3, phase: 2.3, flapRate: 4.2, scaleMul: 0.78 },
  { baseXFrac: 0.68, baseYFrac: 0.26, speedPx: 11, bobAmp: 3, phase: 0.9, flapRate: 3.9, scaleMul: 0.9 },
  { baseXFrac: 0.73, baseYFrac: 0.29, speedPx: 12, bobAmp: 4, phase: 2.8, flapRate: 4.1, scaleMul: 0.78 },
  { baseXFrac: 0.87, baseYFrac: 0.22, speedPx: 10, bobAmp: 2, phase: 4.1, flapRate: 3.6, scaleMul: 0.72 },
];

interface SkyGlint {
  readonly xFrac: number;
  readonly yFrac: number;
  readonly phase: number;
  readonly warm: boolean;
}

const SKY_GLINTS: readonly SkyGlint[] = [
  { xFrac: 0.08, yFrac: 0.09, phase: 0.0, warm: false },
  { xFrac: 0.18, yFrac: 0.15, phase: 1.1, warm: false },
  { xFrac: 0.25, yFrac: 0.07, phase: 2.4, warm: false },
  { xFrac: 0.74, yFrac: 0.08, phase: 0.7, warm: true },
  { xFrac: 0.84, yFrac: 0.12, phase: 1.9, warm: false },
  { xFrac: 0.92, yFrac: 0.06, phase: 3.2, warm: true },
  { xFrac: 0.11, yFrac: 0.23, phase: 2.8, warm: true },
  { xFrac: 0.90, yFrac: 0.19, phase: 0.4, warm: true },
];

export class BackdropManager {
  private readonly scene: Phaser.Scene;
  private readonly reg: TextureRegistry;

  private skyImg: Phaser.GameObjects.Image | null = null;
  private gapMistImg: Phaser.GameObjects.Image | null = null;
  private cloudsLayer: Phaser.GameObjects.TileSprite | null = null;
  private farSkyline: Phaser.GameObjects.TileSprite | null = null;
  private farHazeImg: Phaser.GameObjects.Image | null = null;
  private viaductLayer: Phaser.GameObjects.TileSprite | null = null;
  private trainImg: Phaser.GameObjects.Image | null = null;
  private midSkyline: Phaser.GameObjects.TileSprite | null = null;
  private midHazeImg: Phaser.GameObjects.Image | null = null;
  private polesLayer: Phaser.GameObjects.TileSprite | null = null;
  private glintGfx: Phaser.GameObjects.Graphics | null = null;
  private readonly birdImgs: Phaser.GameObjects.Image[] = [];
  private readonly birdKeys: string[] = [];

  private cachedW = -1;
  private cachedH = -1;
  private cachedPxScale = -1;
  private cachedSkyVirtW = 0;
  private cachedSkyVirtH = 0;

  private cloudsKey: string | null = null;
  private farSkyKey: string | null = null;
  private hazeKey: string | null = null;
  private viaductKey: string | null = null;
  private trainKey: string | null = null;
  private midSkyKey: string | null = null;
  private polesKey: string | null = null;
  private gapMistKey: string | null = null;

  constructor(scene: Phaser.Scene, reg: TextureRegistry) {
    this.scene = scene;
    this.reg = reg;
    this.bakeSharedTextures();
  }

  private bakeSharedTextures(): void {
    this.cloudsKey = this.bakeCloudsTexture();
    this.farSkyKey = this.bakeFarSkylineTexture();
    this.hazeKey = this.bakeAtmosphericHazeTexture();
    this.viaductKey = this.bakeViaductTexture();
    this.trainKey = this.bakeTrainTexture();
    this.midSkyKey = this.bakeMidSkylineTexture();
    this.polesKey = this.bakePolesTexture();
    this.gapMistKey = this.bakeGapMistTexture();
    this.bakeBirdFrames();
  }

  private bakeSkyTexture(virtW: number, virtH: number, isPortrait: boolean): string | null {
    return this.reg.createCanvas('backdrop_sky', virtW, virtH, (pc) => {
      const bandCount = SKY_STOPS.length - 1;
      const quantSteps = 44;
      for (let y = 0; y < virtH; y++) {
        // Compress sunset warmth into lower ~84% while keeping top serene dusky lavender
        const rawNorm = clamp(y / Math.max(1, virtH * 0.84), 0, 1);
        const norm = Math.floor(rawNorm * quantSteps) / quantSteps;
        const scaled = norm * bandCount;
        const idx = Math.min(bandCount - 1, Math.floor(scaled));
        const frac = scaled - idx;
        const cA = SKY_STOPS[idx] ?? PALETTE.skyZenith;
        const cB = SKY_STOPS[idx + 1] ?? PALETTE.skyHorizon;
        pc.hline(0, y, virtW, lerpHexColor(cA, cB, frac));
      }

      // Layered sunset sun disc on the RIGHT (away from top-center title)
      const sunCx = Math.round(virtW * (isPortrait ? 0.77 : 0.81));
      const sunCy = Math.round(virtH * (isPortrait ? 0.30 : 0.32));
      const baseR = Math.max(14, Math.round(Math.min(virtW, virtH) * (isPortrait ? 0.115 : 0.105)));

      // Smooth radial pixel-art sunset glow (no square checkerboard)
      pc.disc(sunCx, sunCy, Math.round(baseR * 2.05), 'rgba(247, 172, 104, 0.10)');
      pc.disc(sunCx, sunCy, Math.round(baseR * 1.65), 'rgba(255, 196, 114, 0.15)');
      pc.disc(sunCx, sunCy, Math.round(baseR * 1.35), 'rgba(255, 209, 124, 0.22)');
      pc.disc(sunCx, sunCy, Math.round(baseR * 1.14), 'rgba(255, 225, 140, 0.30)');

      // Crisp concentric sun disc layers
      pc.disc(sunCx, sunCy, baseR, PALETTE.sunRingMid);
      pc.disc(sunCx, sunCy, Math.round(baseR * 0.76), PALETTE.sunCore);
      pc.disc(sunCx, sunCy, Math.round(baseR * 0.48), PALETTE.sunHotCore);

      // Stylized horizontal twilight shimmer slices across bottom third of sun disc
      for (let slice = 0; slice < 3; slice++) {
        const sy = sunCy + Math.round(baseR * (0.45 + slice * 0.18));
        const halfW = Math.round(Math.sqrt(Math.max(0, baseR * baseR - (sy - sunCy) * (sy - sunCy))));
        if (halfW > 2 && sy >= 0 && sy < virtH) {
          pc.hline(sunCx - halfW, sy, halfW * 2 + 1, PALETTE.skyPeach);
        }
      }
    });
  }

  private bakeAtmosphericHazeTexture(): string | null {
    return this.reg.createCanvas('atmospheric_haze', 8, 64, (pc) => {
      for (let y = 0; y < 64; y++) {
        const t = y / 63;
        // Soft warm purple-rose atmospheric haze increasing toward horizon
        const alpha = (0.08 + t * 0.42).toFixed(3);
        pc.hline(0, y, 8, `rgba(176, 108, 146, ${alpha})`);
      }
    });
  }

  private bakeGapMistTexture(): string | null {
    return this.reg.createCanvas('gap_mist', 128, 128, (pc) => {
      const steps = 16;
      for (let y = 0; y < 128; y++) {
        const t = Math.floor((y / 127) * steps) / steps;
        let col: string = PALETTE.gapTop;
        if (t < 0.35) {
          col = lerpHexColor(PALETTE.gapTop, PALETTE.gapMid, t / 0.35);
        } else if (t < 0.72) {
          col = lerpHexColor(PALETTE.gapMid, PALETTE.gapMist, (t - 0.35) / 0.37);
        } else {
          col = lerpHexColor(PALETTE.gapMist, PALETTE.gapWarm, (t - 0.72) / 0.28);
        }
        pc.hline(0, y, 128, col);
      }
      // Subtle distant lower-alley bokeh lights deep inside gaps
      for (let i = 0; i < 14; i++) {
        const lx = Math.floor(hash1i(i * 19 + 3) * 124);
        const ly = 64 + Math.floor(hash1i(i * 31 + 7) * 58);
        pc.rect(lx, ly, i % 3 === 0 ? 2 : 1, 1, i % 4 === 0 ? PALETTE.farLightWarm : PALETTE.farLightPeach);
      }
    });
  }

  private bakeCloudsTexture(): string | null {
    // 512x128 POT horizontal stylized streak clouds
    return this.reg.createCanvas('clouds', 512, 128, (pc) => {
      const ribbons = [
        { x: 18, y: 34, w: 120, h: 12, thin: true },
        { x: 188, y: 52, w: 146, h: 15, thin: false },
        { x: 365, y: 28, w: 126, h: 11, thin: true },
        { x: 74, y: 78, w: 158, h: 14, thin: false },
        { x: 295, y: 86, w: 170, h: 15, thin: false },
        { x: 432, y: 66, w: 72, h: 10, thin: true },
      ];

      for (const r of ribbons) {
        // Long wispy tail + flat sunlit bottom + puffy top steps
        pc.rect(r.x + 8, r.y + r.h - 4, r.w - 16, 4, PALETTE.cloudWarm);
        pc.hline(r.x + 14, r.y + r.h - 1, r.w - 28, PALETTE.cloudRim);
        pc.rect(r.x + 18, r.y + 3, r.w - 36, r.h - 7, PALETTE.cloudMid);
        // Sculpted top puffs
        const puffCount = Math.max(2, Math.floor(r.w / 32));
        for (let p = 0; p < puffCount; p++) {
          const px = r.x + 22 + Math.floor((p * (r.w - 48)) / Math.max(1, puffCount - 1));
          const pw = 18 + Math.floor(hash2i(px, r.y) * 20);
          const ph = r.thin ? 4 : 6;
          pc.rect(px, r.y, pw, ph, PALETTE.cloudShadow);
          pc.rect(px + 2, r.y + 2, pw - 4, ph - 1, PALETTE.cloudMid);
        }
        // Tapered horizontal wisps extending left and right
        pc.hline(r.x, r.y + r.h - 3, 18, PALETTE.cloudWarm);
        pc.hline(r.x + r.w - 16, r.y + r.h - 3, 18, PALETTE.cloudRim);
      }
    });
  }

  private bakeFarSkylineTexture(): string | null {
    // 512x128 POT distant skyline silhouettes with lots of lights
    return this.reg.createCanvas('far_skyline', 512, 128, (pc) => {
      let x = 0;
      let idx = 0;
      while (x < 512) {
        const bw = 18 + Math.floor(hash1i(idx * 13 + 5) * 28);
        const bh = 32 + Math.floor(hash1i(idx * 29 + 11) * 62);
        const topY = 128 - bh;
        const w = Math.min(bw, 512 - x);
        const shade = idx % 2 === 0 ? PALETTE.farSkyBase : PALETTE.farSkyShade;

        pc.rect(x, topY, w, bh, shade);
        // Right-facing sunset rim
        pc.vline(x + w - 1, topY, bh, PALETTE.farSkyRim);
        pc.hline(x, topY, w, PALETTE.farSkyRim);

        // Varied silhouettes: spire, stepped top, or sloped roof
        const style = idx % 5;
        if (style === 0 && w >= 16) {
          pc.rect(x + 4, topY - 10, w - 8, 10, shade);
          pc.vline(x + Math.floor(w / 2), topY - 22, 12, PALETTE.farSkyRim);
          pc.px(x + Math.floor(w / 2), topY - 23, PALETTE.farLightPeach);
        } else if (style === 2 && w >= 18) {
          for (let s = 0; s < 6; s++) {
            pc.hline(x + s, topY - s, w - s * 2, shade);
          }
        } else if (style === 3 && w >= 14) {
          pc.rect(x + 3, topY - 6, w - 6, 6, shade);
        }

        // Sparse, soft pastel distant lights (avoid competing with pickups)
        for (let wy = topY + 7; wy < 120; wy += 6) {
          for (let wx = x + 3; wx < x + w - 3; wx += 5) {
            const roll = hash2i(wx, wy + idx);
            if (roll > 0.78) {
              pc.px(wx, wy, roll > 0.90 ? PALETTE.farLightWarm : PALETTE.farLightPeach);
            }
          }
        }

        x += bw - 2; // slight overlap so skyline forms continuous city mass
        idx++;
      }

      // Built-in warm purple atmospheric mist across lower 70% of far skyline
      for (let y = 38; y < 128; y++) {
        const t = (y - 38) / 90;
        const alpha = (t * 0.36).toFixed(3);
        pc.hline(0, y, 512, `rgba(196, 128, 158, ${alpha})`);
      }
    });
  }

  private bakeViaductTexture(): string | null {
    // 256x64 POT arched commuter viaduct
    return this.reg.createCanvas('viaduct', 256, 64, (pc) => {
      // Track deck & parapet at y = 16..26
      pc.rect(0, 18, 256, 8, PALETTE.viaductStone);
      pc.hline(0, 18, 256, PALETTE.viaductHighlight);
      pc.hline(0, 25, 256, PALETTE.viaductShadow);

      // Catenary overhead poles along viaduct
      for (let gx = 16; gx < 256; gx += 64) {
        pc.rect(gx, 4, 2, 14, PALETTE.viaductStone);
        pc.hline(gx - 3, 5, 8, PALETTE.viaductHighlight);
      }
      pc.hline(0, 6, 256, PALETTE.viaductShadow);

      // Masonry piers & semicircular arch spans (4 arches per 256px)
      const span = 64;
      for (let a = 0; a < 4; a++) {
        const ax = a * span;
        // Pier columns
        pc.rect(ax, 26, 14, 38, PALETTE.viaductStone);
        pc.vline(ax + 13, 26, 38, PALETTE.viaductHighlight);
        pc.rect(ax + span - 6, 26, 6, 38, PALETTE.viaductStone);

        // Arch spandrel fill above curve
        const cx = ax + 36;
        const archR = 22;
        for (let dy = 0; dy <= archR; dy++) {
          const halfHole = Math.floor(Math.sqrt(archR * archR - dy * dy));
          const leftFill = cx - halfHole - (ax + 14);
          if (leftFill > 0) {
            pc.rect(ax + 14, 26 + (archR - dy), leftFill, 1, PALETTE.viaductStone);
          }
          const rightStart = cx + halfHole;
          const rightFill = ax + span - 6 - rightStart;
          if (rightFill > 0) {
            pc.rect(rightStart, 26 + (archR - dy), rightFill, 1, PALETTE.viaductStone);
          }
          // Arch inner shadow rim
          pc.px(cx - halfHole, 26 + (archR - dy), PALETTE.viaductShadow);
          pc.px(cx + halfHole, 26 + (archR - dy), PALETTE.viaductHighlight);
        }
      }
    });
  }

  private bakeTrainTexture(): string | null {
    // 200x20: 4-car sleek commuter train ("Train Seven")
    return this.reg.createCanvas('commuter_train', 200, 20, (pc) => {
      // Headlight beam cone extending forward (right)
      for (let bx = 176; bx < 200; bx++) {
        const t = (bx - 176) / 24;
        const halfH = Math.round(1 + t * 4);
        const alpha = (0.36 * (1 - t)).toFixed(2);
        pc.rect(bx, 11 - halfH, 1, halfH * 2, `rgba(255, 246, 204, ${alpha})`);
      }

      // 4 connected carriages (each 41px wide + 2px coupler)
      for (let car = 0; car < 4; car++) {
        const cx = 4 + car * 43;
        const cw = 40;
        const isLead = car === 3;

        pc.rect(cx, 5, cw, 12, PALETTE.trainBody);
        pc.hline(cx + 1, 4, cw - 2, PALETTE.trainRoof);
        pc.hline(cx, 12, cw, PALETTE.trainStripe);

        // Passenger windows glowing warm
        for (let wx = cx + 4; wx < cx + cw - 7; wx += 7) {
          pc.rect(wx, 7, 5, 4, PALETTE.trainWindow);
          pc.hline(wx + 1, 7, 3, PALETTE.trainWindowHot);
        }

        // Coupler between cars
        if (car < 3) {
          pc.rect(cx + cw, 11, 3, 4, PALETTE.ink);
        }

        // Roof pantograph on car 2
        if (car === 2) {
          pc.px(cx + 18, 3, PALETTE.trainRoof);
          pc.px(cx + 20, 2, PALETTE.trainRoof);
          pc.hline(cx + 17, 1, 7, PALETTE.viaductHighlight);
        }

        // Bright headlight on lead nose
        if (isLead) {
          pc.rect(cx + cw - 3, 10, 3, 3, PALETTE.trainHeadlight);
        }
      }
    });
  }

  private bakeMidSkylineTexture(): string | null {
    // 512x128 POT medium plum mid-skyline with varied silhouettes & dimmed pastel windows
    return this.reg.createCanvas('mid_skyline', 512, 128, (pc) => {
      let x = 0;
      let idx = 0;
      while (x < 512) {
        const bw = 22 + Math.floor(hash1i(idx * 17 + 9) * 28);
        const bh = 28 + Math.floor(hash1i(idx * 23 + 3) * 46);
        const topY = 128 - bh;
        const w = Math.min(bw, 512 - x);
        const body = idx % 2 === 0 ? PALETTE.midSkyBase : PALETTE.midSkyShade;

        pc.rect(x, topY, w, bh, body);
        pc.hline(x, topY, w, PALETTE.midSkyRim);
        pc.vline(x + w - 1, topY, bh, PALETTE.midSkyRim);

        // Distinct rooftop silhouettes
        const roofType = idx % 4;
        if (roofType === 0 && w >= 20) {
          for (let ry = 0; ry < 8; ry++) {
            pc.hline(x + ry, topY - ry, Math.max(2, w - ry * 2), body);
          }
        } else if (roofType === 1 && w >= 18) {
          pc.rect(x + 6, topY - 10, 8, 6, body);
          pc.vline(x + 7, topY - 4, 4, body);
          pc.vline(x + 12, topY - 4, 4, body);
          pc.hline(x + 7, topY - 11, 6, PALETTE.midSkyRim);
        } else if (roofType === 2 && w >= 22) {
          pc.rect(x + 4, topY - 6, 9, 6, body);
          pc.rect(x + w - 8, topY - 13, 3, 13, body);
        } else if (w >= 16) {
          pc.rect(x + 4, topY - 7, w - 8, 2, PALETTE.midSkyRim);
          pc.vline(x + 5, topY - 5, 5, body);
          pc.vline(x + w - 6, topY - 5, 5, body);
        }

        // Sparse, muted pastel window clusters (not bright yellow pickup-clones)
        for (let wy = topY + 8; wy < 120; wy += 8) {
          for (let wx = x + 4; wx < x + w - 5; wx += 7) {
            const roll = hash2i(wx + idx * 5, wy);
            if (roll > 0.74) {
              const col =
                roll > 0.94
                  ? PALETTE.midLightTeal
                  : roll > 0.84
                  ? PALETTE.midLightGold
                  : PALETTE.midLightAmber;
              pc.rect(wx, wy, 2, 3, col);
            }
          }
        }

        // Occasional narrow alley gaps so far skyline & haze show through
        x += bw + (idx % 4 === 2 ? 7 : -1);
        idx++;
      }
    });
  }

  private bakePolesTexture(): string | null {
    // 256x128 POT utility poles + sagging suspended catenary wires
    return this.reg.createCanvas('poles_wires', 256, 128, (pc) => {
      const polePositions = [32, 160];
      for (const px of polePositions) {
        pc.rect(px, 24, 3, 104, PALETTE.poleDark);
        pc.vline(px + 2, 24, 104, PALETTE.poleRim);
        // Crossarms & insulators
        pc.rect(px - 8, 32, 19, 2, PALETTE.poleDark);
        pc.rect(px - 6, 44, 15, 2, PALETTE.poleDark);
        pc.px(px - 7, 31, PALETTE.poleRim);
        pc.px(px + 9, 31, PALETTE.poleRim);
        pc.px(px - 5, 43, PALETTE.poleRim);
        pc.px(px + 7, 43, PALETTE.poleRim);
      }

      // Parabolic sagging catenary wires across tile wrap
      const drawWire = (yStart: number, sag: number): void => {
        const span = 128;
        for (let x = 0; x < 256; x++) {
          const local = ((x - 32 + 256) % span) / span;
          const sagOffset = Math.round(4 * sag * local * (1 - local));
          pc.px(x, yStart + sagOffset, PALETTE.wireColor);
        }
      };

      drawWire(32, 11);
      drawWire(44, 14);
      drawWire(50, 9);
    });
  }

  private bakeBirdFrames(): void {
    const frames: readonly (readonly string[])[] = [
      ['bb........bb', '..bb....bb..', '....bbbb....'],
      ['............', 'bbbb....bbbb', '....bbbb....'],
      ['....bbbb....', '..bb....bb..', 'bb........bb'],
    ];
    const colors: Readonly<Record<string, string>> = { b: PALETTE.birdSilhouette };
    for (let i = 0; i < frames.length; i++) {
      const rows = frames[i];
      if (!rows) continue;
      const key = this.reg.createCanvas(`bird_${i}`, 12, 4, (pc) => {
        pc.drawAscii(rows, colors, 0, 0);
      });
      if (key) this.birdKeys.push(key);
    }
  }

  private ensureLayers(): void {
    if (!this.gapMistImg && this.gapMistKey) {
      this.gapMistImg = this.scene.add.image(0, 0, this.gapMistKey).setOrigin(0, 0).setDepth(1);
    }
    if (!this.cloudsLayer && this.cloudsKey) {
      this.cloudsLayer = this.scene.add
        .tileSprite(0, 0, 512, 128, this.cloudsKey)
        .setOrigin(0, 0)
        .setDepth(2)
        .setAlpha(0.88);
    }
    if (!this.glintGfx) {
      this.glintGfx = this.scene.add.graphics().setDepth(2);
    }
    if (!this.farSkyline && this.farSkyKey) {
      this.farSkyline = this.scene.add
        .tileSprite(0, 0, 512, 128, this.farSkyKey)
        .setOrigin(0, 0)
        .setDepth(3);
    }
    if (!this.farHazeImg && this.hazeKey) {
      this.farHazeImg = this.scene.add
        .image(0, 0, this.hazeKey)
        .setOrigin(0, 0)
        .setDepth(3.5)
        .setAlpha(0.75);
    }
    if (!this.midSkyline && this.midSkyKey) {
      this.midSkyline = this.scene.add
        .tileSprite(0, 0, 512, 128, this.midSkyKey)
        .setOrigin(0, 0)
        .setDepth(4);
    }
    if (!this.midHazeImg && this.hazeKey) {
      this.midHazeImg = this.scene.add
        .image(0, 0, this.hazeKey)
        .setOrigin(0, 0)
        .setDepth(4.5)
        .setAlpha(0.45);
    }
    if (!this.viaductLayer && this.viaductKey) {
      this.viaductLayer = this.scene.add
        .tileSprite(0, 0, 256, 64, this.viaductKey)
        .setOrigin(0, 0)
        .setDepth(5);
    }
    if (!this.trainImg && this.trainKey) {
      this.trainImg = this.scene.add.image(0, 0, this.trainKey).setOrigin(0, 1).setDepth(6);
    }
    if (this.birdImgs.length === 0 && this.birdKeys.length > 0) {
      const firstKey = this.birdKeys[0]!;
      for (let i = 0; i < BIRDS.length; i++) {
        this.birdImgs.push(
          this.scene.add.image(0, 0, firstKey).setOrigin(0.5, 0.5).setDepth(6.5)
        );
      }
    }
    if (!this.polesLayer && this.polesKey) {
      this.polesLayer = this.scene.add
        .tileSprite(0, 0, 256, 128, this.polesKey)
        .setOrigin(0, 0)
        .setDepth(7)
        .setAlpha(0.72);
    }
  }

  update(
    width: number,
    height: number,
    scale: number,
    originX: number,
    groundY: number,
    timeMs: number
  ): void {
    this.ensureLayers();

    const pxScale = Math.max(2, Math.round(Math.min(width, height) / 210));
    const isPortrait = height > width;

    // Rebuild cached sky texture only when viewport dimensions or pixel scale change
    if (
      Math.abs(width - this.cachedW) >= 1 ||
      Math.abs(height - this.cachedH) >= 1 ||
      pxScale !== this.cachedPxScale
    ) {
      this.cachedW = width;
      this.cachedH = height;
      this.cachedPxScale = pxScale;
      this.cachedSkyVirtW = Math.max(64, Math.ceil(width / pxScale));
      this.cachedSkyVirtH = Math.max(64, Math.ceil(height / pxScale));

      const skyKey = this.bakeSkyTexture(this.cachedSkyVirtW, this.cachedSkyVirtH, isPortrait);
      if (skyKey) {
        if (!this.skyImg) {
          this.skyImg = this.scene.add.image(0, 0, skyKey).setOrigin(0, 0).setDepth(0);
        } else {
          this.skyImg.setTexture(skyKey);
        }
        this.skyImg.setDisplaySize(width, height);
      }
    }

    // Horizon baseline anchored near groundY, clamped so portrait/landscape always compose cleanly
    const horizonY = clamp(groundY, height * 0.46, height * 0.80);
    const worldScroll = -originX;
    const tSec = timeMs * 0.001;

    // Lower alley mist visible inside rooftop gaps
    if (this.gapMistImg) {
      const mistTop = Math.floor(horizonY - 6);
      this.gapMistImg.setPosition(0, mistTop);
      this.gapMistImg.setDisplaySize(width, Math.max(16, height - mistTop));
    }

    // Stylized horizontal streak clouds (drifting smoothly in mid-upper sky, leaving top center calm)
    if (this.cloudsLayer) {
      const cloudScale = Math.max(2, Math.round(pxScale * 0.95));
      const cloudH = 128 * cloudScale;
      const cloudTop = Math.round(clamp(horizonY - cloudH * 1.38, height * 0.19, height * 0.45));
      this.cloudsLayer.setPosition(0, cloudTop);
      if (this.cloudsLayer.width !== width || this.cloudsLayer.height !== cloudH) {
        this.cloudsLayer.setSize(width, cloudH);
      }
      this.cloudsLayer.setTileScale(cloudScale, cloudScale);
      this.cloudsLayer.tilePositionX = (worldScroll * 0.03 + tSec * 10) / cloudScale;
    }

    // Upper-sky subtle twinkling glints (kept outside top-center title box)
    if (this.glintGfx) {
      this.glintGfx.clear();
      const gp = Math.max(1, Math.round(pxScale * 0.65));
      for (const g of SKY_GLINTS) {
        const pulse = 0.5 + 0.5 * Math.sin(tSec * 2.1 + g.phase);
        if (pulse < 0.25) continue;
        const gx = Math.round(g.xFrac * width);
        const gy = Math.round(g.yFrac * height);
        const alpha = 0.25 + pulse * 0.55;
        this.glintGfx.fillStyle(g.warm ? 0xffe9b8 : 0xcfa6cf, alpha);
        this.glintGfx.fillRect(gx, gy, gp, gp);
        if (pulse > 0.72) {
          this.glintGfx.fillRect(gx - gp, gy, gp * 3, gp);
          this.glintGfx.fillRect(gx, gy - gp, gp, gp * 3);
        }
      }
    }

    // Far skyline (capped so spires never enter top-center title band)
    const maxSkylineScale = Math.max(1, Math.floor((height * 0.37) / 128));
    const cityScale = clamp(
      Math.round(Math.min(pxScale, Math.max(2, scale * 1.35))),
      2,
      Math.max(2, maxSkylineScale)
    );
    if (this.farSkyline) {
      const farH = 128 * cityScale;
      const farTop = Math.round(horizonY - farH + 14 * cityScale);
      this.farSkyline.setPosition(0, farTop);
      if (this.farSkyline.width !== width || this.farSkyline.height !== farH) {
        this.farSkyline.setSize(width, farH);
      }
      this.farSkyline.setTileScale(cityScale, cityScale);
      this.farSkyline.tilePositionX = (worldScroll * 0.11) / cityScale;

      if (this.farHazeImg) {
        const hazeTop = Math.round(farTop + farH * 0.25);
        this.farHazeImg.setPosition(0, hazeTop);
        this.farHazeImg.setDisplaySize(width, Math.max(16, Math.round(horizonY - hazeTop + 8)));
      }
    }

    // Mid skyline (positioned behind viaduct so viaduct + train remain clearly visible)
    if (this.midSkyline) {
      const midH = 128 * cityScale;
      const midTop = Math.round(horizonY - midH + 18 * cityScale);
      this.midSkyline.setPosition(0, midTop);
      if (this.midSkyline.width !== width || this.midSkyline.height !== midH) {
        this.midSkyline.setSize(width, midH);
      }
      this.midSkyline.setTileScale(cityScale, cityScale);
      this.midSkyline.tilePositionX = (worldScroll * 0.28) / cityScale;

      if (this.midHazeImg) {
        const hazeTop = Math.round(midTop + midH * 0.35);
        this.midHazeImg.setPosition(0, hazeTop);
        this.midHazeImg.setDisplaySize(width, Math.max(16, Math.round(horizonY - hazeTop + 8)));
      }
    }

    // Distant viaduct + moving commuter train (in front of mid skyline)
    const viaductScale = Math.max(2, Math.round(cityScale * 0.90));
    const viaductDeckY = Math.round(horizonY - 36 * viaductScale);
    if (this.viaductLayer) {
      const vh = 64 * viaductScale;
      this.viaductLayer.setPosition(0, Math.round(viaductDeckY - 18 * viaductScale));
      if (this.viaductLayer.width !== width || this.viaductLayer.height !== vh) {
        this.viaductLayer.setSize(width, vh);
      }
      this.viaductLayer.setTileScale(viaductScale, viaductScale);
      this.viaductLayer.tilePositionX = (worldScroll * 0.38) / viaductScale;
    }

    if (this.trainImg) {
      const trainW = 200 * viaductScale;
      const trainH = 20 * viaductScale;
      const span = width + trainW + 180;
      const trainWorldPx = (tSec * 56 + worldScroll * 0.38) % span;
      const wrappedX = ((trainWorldPx % span) + span) % span - trainW;
      this.trainImg.setPosition(Math.round(wrappedX), Math.round(viaductDeckY + 1));
      this.trainImg.setDisplaySize(trainW, trainH);
    }

    // Birds gliding across the sunset sky
    for (let i = 0; i < BIRDS.length; i++) {
      const actor = BIRDS[i];
      const img = this.birdImgs[i];
      if (!actor || !img || this.birdKeys.length === 0) continue;
      const flapIdx = Math.floor(tSec * actor.flapRate + actor.phase) % this.birdKeys.length;
      const key = this.birdKeys[flapIdx];
      if (key) img.setTexture(key);

      const bx = ((actor.baseXFrac * width + tSec * actor.speedPx) % (width + 40)) - 20;
      const by =
        actor.baseYFrac * height + Math.sin(tSec * 1.8 + actor.phase) * actor.bobAmp;
      const bScale = Math.max(1.5, pxScale * 0.65 * actor.scaleMul);
      img.setPosition(Math.round(bx), Math.round(by));
      img.setDisplaySize(Math.round(12 * bScale), Math.round(4 * bScale));
    }

    // Utility poles & suspended wires in mid-foreground
    if (this.polesLayer) {
      const poleScale = Math.max(2, Math.round(scale * 1.25));
      const poleH = 128 * poleScale;
      this.polesLayer.setPosition(0, Math.round(horizonY - poleH + 12 * poleScale));
      if (this.polesLayer.width !== width || this.polesLayer.height !== poleH) {
        this.polesLayer.setSize(width, poleH);
      }
      this.polesLayer.setTileScale(poleScale, poleScale);
      this.polesLayer.tilePositionX = (worldScroll * 0.60) / poleScale;
    }
  }

  dispose(): void {
    this.skyImg?.destroy();
    this.gapMistImg?.destroy();
    this.cloudsLayer?.destroy();
    this.glintGfx?.destroy();
    this.farSkyline?.destroy();
    this.farHazeImg?.destroy();
    this.viaductLayer?.destroy();
    this.trainImg?.destroy();
    this.midSkyline?.destroy();
    this.midHazeImg?.destroy();
    this.polesLayer?.destroy();
    for (const img of this.birdImgs) {
      img.destroy();
    }
    this.birdImgs.length = 0;
    this.skyImg = null;
    this.gapMistImg = null;
    this.cloudsLayer = null;
    this.glintGfx = null;
    this.farSkyline = null;
    this.farHazeImg = null;
    this.viaductLayer = null;
    this.trainImg = null;
    this.midSkyline = null;
    this.midHazeImg = null;
    this.polesLayer = null;
  }
}
