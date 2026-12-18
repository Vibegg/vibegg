import { PALETTE, PixelCanvas, TextureRegistry, hash2i } from './palette';

export type CourierPose =
  | 'idle_0'
  | 'idle_1'
  | 'run_0'
  | 'run_1'
  | 'run_2'
  | 'run_3'
  | 'run_4'
  | 'run_5'
  | 'jump_rise'
  | 'jump_apex'
  | 'jump_fall'
  | 'won'
  | 'lost';

export interface CourierPoseSpec {
  readonly key: string;
  readonly scarfAnchorX: number;
  readonly scarfAnchorY: number;
  readonly parcelAnchorX: number;
  readonly parcelAnchorY: number;
}

export interface SpriteAtlas {
  readonly courier: Record<CourierPose, CourierPoseSpec>;
  readonly pickupKey: string | null;
  readonly pickupGlowKey: string | null;
  readonly carriedParcelKey: string | null;
  readonly steamDeviceKey: string | null;
  readonly steamPlumes: readonly string[];
  readonly stationKey: string | null;
  readonly roofFacades: readonly string[];
  readonly roofTrims: readonly string[];
  readonly props: {
    readonly waterTower: string | null;
    readonly acUnit: string | null;
    readonly chimney: string | null;
    readonly antenna: string | null;
    readonly vents: readonly string[];
  };
}

const COURIER_COLORS: Readonly<Record<string, string>> = {
  k: PALETTE.ink,
  h: PALETTE.hair,
  c: PALETTE.capRim,
  s: PALETTE.skin,
  d: PALETTE.skinShade,
  Y: PALETTE.jacketHot,
  y: PALETTE.jacket,
  o: PALETTE.jacketShade,
  b: PALETTE.jacketDeep,
  L: PALETTE.auraCream,
  R: PALETTE.scarfHot,
  r: PALETTE.scarf,
  m: PALETTE.scarfDeep,
  P: PALETTE.pantsLight,
  p: PALETTE.pants,
  t: PALETTE.boots,
  w: PALETTE.sole,
};

interface PoseTemplate {
  readonly headDx: number;
  readonly headDy: number;
  readonly torsoDx: number;
  readonly torsoDy: number;
  readonly scarfAnchorX: number;
  readonly scarfAnchorY: number;
  readonly parcelAnchorX: number;
  readonly parcelAnchorY: number;
  readonly lean: number;
  readonly armMode: 'idle' | 'forward' | 'back' | 'mid' | 'up' | 'spread' | 'win' | 'down';
  readonly legMode:
    | 'stand'
    | 'stride_a'
    | 'stride_b'
    | 'pass_a'
    | 'stride_c'
    | 'stride_d'
    | 'pass_b'
    | 'jump_up'
    | 'jump_mid'
    | 'jump_down'
    | 'win'
    | 'sit';
}

const POSE_TEMPLATES: Record<CourierPose, PoseTemplate> = {
  idle_0: {
    headDx: 0,
    headDy: 0,
    torsoDx: 0,
    torsoDy: 0,
    scarfAnchorX: 12,
    scarfAnchorY: 17,
    parcelAnchorX: 12,
    parcelAnchorY: 25,
    lean: 0,
    armMode: 'idle',
    legMode: 'stand',
  },
  idle_1: {
    headDx: 0,
    headDy: 1,
    torsoDx: 0,
    torsoDy: 1,
    scarfAnchorX: 12,
    scarfAnchorY: 18,
    parcelAnchorX: 12,
    parcelAnchorY: 26,
    lean: 0,
    armMode: 'idle',
    legMode: 'stand',
  },
  run_0: {
    headDx: 2,
    headDy: 0,
    torsoDx: 1,
    torsoDy: 0,
    scarfAnchorX: 13,
    scarfAnchorY: 17,
    parcelAnchorX: 12,
    parcelAnchorY: 24,
    lean: 1,
    armMode: 'forward',
    legMode: 'stride_a',
  },
  run_1: {
    headDx: 2,
    headDy: 1,
    torsoDx: 1,
    torsoDy: 1,
    scarfAnchorX: 13,
    scarfAnchorY: 18,
    parcelAnchorX: 12,
    parcelAnchorY: 25,
    lean: 1,
    armMode: 'mid',
    legMode: 'stride_b',
  },
  run_2: {
    headDx: 2,
    headDy: -1,
    torsoDx: 1,
    torsoDy: -1,
    scarfAnchorX: 13,
    scarfAnchorY: 16,
    parcelAnchorX: 12,
    parcelAnchorY: 23,
    lean: 1,
    armMode: 'back',
    legMode: 'pass_a',
  },
  run_3: {
    headDx: 2,
    headDy: 0,
    torsoDx: 1,
    torsoDy: 0,
    scarfAnchorX: 13,
    scarfAnchorY: 17,
    parcelAnchorX: 12,
    parcelAnchorY: 24,
    lean: 1,
    armMode: 'back',
    legMode: 'stride_c',
  },
  run_4: {
    headDx: 2,
    headDy: 1,
    torsoDx: 1,
    torsoDy: 1,
    scarfAnchorX: 13,
    scarfAnchorY: 18,
    parcelAnchorX: 12,
    parcelAnchorY: 25,
    lean: 1,
    armMode: 'mid',
    legMode: 'stride_d',
  },
  run_5: {
    headDx: 2,
    headDy: -1,
    torsoDx: 1,
    torsoDy: -1,
    scarfAnchorX: 13,
    scarfAnchorY: 16,
    parcelAnchorX: 12,
    parcelAnchorY: 23,
    lean: 1,
    armMode: 'forward',
    legMode: 'pass_b',
  },
  jump_rise: {
    headDx: 2,
    headDy: -2,
    torsoDx: 1,
    torsoDy: -2,
    scarfAnchorX: 13,
    scarfAnchorY: 15,
    parcelAnchorX: 12,
    parcelAnchorY: 22,
    lean: 1,
    armMode: 'up',
    legMode: 'jump_up',
  },
  jump_apex: {
    headDx: 2,
    headDy: -2,
    torsoDx: 1,
    torsoDy: -2,
    scarfAnchorX: 13,
    scarfAnchorY: 15,
    parcelAnchorX: 12,
    parcelAnchorY: 22,
    lean: 1,
    armMode: 'spread',
    legMode: 'jump_mid',
  },
  jump_fall: {
    headDx: 1,
    headDy: -1,
    torsoDx: 0,
    torsoDy: -1,
    scarfAnchorX: 12,
    scarfAnchorY: 16,
    parcelAnchorX: 12,
    parcelAnchorY: 23,
    lean: 0,
    armMode: 'up',
    legMode: 'jump_down',
  },
  won: {
    headDx: 0,
    headDy: -1,
    torsoDx: 0,
    torsoDy: -1,
    scarfAnchorX: 12,
    scarfAnchorY: 16,
    parcelAnchorX: 17,
    parcelAnchorY: 10,
    lean: 0,
    armMode: 'win',
    legMode: 'win',
  },
  lost: {
    headDx: -1,
    headDy: 8,
    torsoDx: -1,
    torsoDy: 8,
    scarfAnchorX: 11,
    scarfAnchorY: 25,
    parcelAnchorX: 10,
    parcelAnchorY: 34,
    lean: -1,
    armMode: 'down',
    legMode: 'sit',
  },
};

const HEAD_ROWS: readonly string[] = [
  '...kkkkkkk....',
  '..khhhhhhLk...',
  '.khhcccccccLk.',
  '.khcccccccccck',
  '.khhhsssssssk.',
  'khhhsssksssdk.',
  'khhsssssssdsk.',
  '.khhssssddssk.',
  '..kksssssskk..',
  '....kkkkkk....',
];

const TORSO_ROWS: readonly string[] = [
  '..kRRRRRRRk....',
  '.kRRRRrrrrrkk..',
  '.krmmmmmmmmmk..',
  'kLLYYYYYYYYYYk.',
  'kbyYYYYYYYYYYLk',
  'kbyyyYyyyyYYyLk',
  'kbyyyyyoyyYYyok',
  'kboyyooyyyyyyok',
  'kbooyyoyyyooook',
  'kbbboyyyyyooobk',
  '.kbbyyyyyyybbk.',
  '.kbbbbbbbbbbbk.',
  '..kkkkkkkkkkk..',
];

function drawCourierPose(pc: PixelCanvas, tpl: PoseTemplate): void {
  const hx = 9 + tpl.headDx;
  const hy = 4 + tpl.headDy;
  const tx = 8 + tpl.torsoDx;
  const ty = 14 + tpl.torsoDy;

  // Back arm (behind torso)
  if (tpl.armMode === 'forward') {
    pc.rect(tx - 3, ty + 3, 4, 7, PALETTE.ink);
    pc.rect(tx - 2, ty + 4, 3, 5, PALETTE.jacketDeep);
    pc.rect(tx - 3, ty + 9, 2, 2, PALETTE.skinShade);
  } else if (tpl.armMode === 'back') {
    pc.rect(tx + 12, ty + 3, 5, 4, PALETTE.ink);
    pc.rect(tx + 12, ty + 4, 4, 2, PALETTE.jacketShade);
    pc.rect(tx + 16, ty + 4, 2, 2, PALETTE.skinShade);
  } else if (tpl.armMode === 'up') {
    pc.rect(tx + 11, ty - 5, 4, 8, PALETTE.ink);
    pc.rect(tx + 12, ty - 4, 2, 6, PALETTE.jacketShade);
    pc.rect(tx + 12, ty - 6, 2, 2, PALETTE.skin);
  } else if (tpl.armMode === 'win') {
    pc.rect(tx + 12, ty - 7, 4, 9, PALETTE.ink);
    pc.rect(tx + 13, ty - 6, 2, 7, PALETTE.jacket);
    pc.rect(tx + 13, ty - 8, 3, 2, PALETTE.skin);
  }

  // Legs (planted feet always land at y = 49)
  drawCourierLegs(pc, tpl, tx, ty);

  // Torso jacket + chunky scarf collar
  pc.drawAscii(TORSO_ROWS, COURIER_COLORS, tx, ty);

  // Diagonal messenger strap across bright yellow jacket
  pc.px(tx + 4, ty + 3, PALETTE.ink);
  pc.px(tx + 5, ty + 4, PALETTE.ink);
  pc.px(tx + 6, ty + 5, PALETTE.pantsLight);
  pc.px(tx + 7, ty + 6, PALETTE.ink);
  pc.px(tx + 8, ty + 7, PALETTE.pantsLight);
  pc.px(tx + 9, ty + 8, PALETTE.ink);
  pc.px(tx + 10, ty + 9, PALETTE.steamBrass);

  // Head + cap
  pc.drawAscii(HEAD_ROWS, COURIER_COLORS, hx, hy);
  // Crisp highlight on cap visor
  pc.hline(hx + 4, hy + 2, 6, PALETTE.sole);
  pc.px(hx + 7, hy + 5, PALETTE.ink); // expressive eye

  // Front arm (in front of torso)
  drawCourierFrontArm(pc, tpl, tx, ty);
}

function drawCourierFrontArm(
  pc: PixelCanvas,
  tpl: PoseTemplate,
  tx: number,
  ty: number
): void {
  switch (tpl.armMode) {
    case 'idle':
      pc.rect(tx + 3, ty + 4, 5, 8, PALETTE.ink);
      pc.rect(tx + 4, ty + 4, 3, 6, PALETTE.jacketHot);
      pc.rect(tx + 4, ty + 10, 3, 2, PALETTE.skin);
      break;
    case 'forward':
      pc.rect(tx + 9, ty + 4, 7, 4, PALETTE.ink);
      pc.rect(tx + 9, ty + 5, 5, 2, PALETTE.jacketHot);
      pc.rect(tx + 14, ty + 5, 2, 2, PALETTE.skin);
      break;
    case 'mid':
      pc.rect(tx + 5, ty + 5, 6, 5, PALETTE.ink);
      pc.rect(tx + 6, ty + 6, 4, 3, PALETTE.jacketHot);
      pc.rect(tx + 9, ty + 8, 2, 2, PALETTE.skin);
      break;
    case 'back':
      pc.rect(tx, ty + 5, 5, 6, PALETTE.ink);
      pc.rect(tx + 1, ty + 6, 3, 4, PALETTE.jacket);
      pc.rect(tx, ty + 9, 2, 2, PALETTE.skin);
      break;
    case 'up':
      pc.rect(tx, ty - 4, 4, 9, PALETTE.ink);
      pc.rect(tx + 1, ty - 3, 2, 7, PALETTE.jacketHot);
      pc.rect(tx + 1, ty - 5, 2, 2, PALETTE.skin);
      break;
    case 'spread':
      pc.rect(tx - 4, ty + 3, 6, 4, PALETTE.ink);
      pc.rect(tx - 3, ty + 4, 4, 2, PALETTE.jacketHot);
      pc.rect(tx - 5, ty + 4, 2, 2, PALETTE.skin);
      break;
    case 'win':
      pc.rect(tx - 2, ty - 6, 4, 9, PALETTE.ink);
      pc.rect(tx - 1, ty - 5, 2, 7, PALETTE.jacketHot);
      pc.rect(tx - 2, ty - 7, 2, 2, PALETTE.skin);
      break;
    case 'down':
      pc.rect(tx + 8, ty + 6, 5, 7, PALETTE.ink);
      pc.rect(tx + 9, ty + 7, 3, 4, PALETTE.jacket);
      pc.rect(tx + 10, ty + 11, 2, 2, PALETTE.skin);
      break;
  }
}

function drawBootLeg(
  pc: PixelCanvas,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  back: boolean
): void {
  const pantColor = back ? PALETTE.pants : PALETTE.pantsLight;
  const bootColor = back ? PALETTE.boots : PALETTE.stationSteel;
  const steps = Math.max(Math.abs(x2 - x1), Math.abs(y2 - y1), 1);
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const lx = Math.round(x1 + (x2 - x1) * t);
    const ly = Math.round(y1 + (y2 - y1) * t);
    const isBoot = i >= steps - 3;
    // Crisp dark outline around leg + 3-4px inner leg + subtle rim light on front leg
    pc.rect(lx - 2, ly - 1, 6, 4, PALETTE.ink);
    pc.rect(lx - 1, ly, 4, 2, isBoot ? bootColor : pantColor);
    if (!back && !isBoot) {
      pc.px(lx + 2, ly, PALETTE.capRim);
    }
  }
  // Boot toe + high-contrast sole
  pc.rect(x2 - 1, y2, 7, 3, PALETTE.ink);
  pc.rect(x2, y2, 5, 2, bootColor);
  pc.hline(x2, y2 + 2, 6, PALETTE.sole);
}

function drawCourierLegs(
  pc: PixelCanvas,
  tpl: PoseTemplate,
  tx: number,
  ty: number
): void {
  const hipY = ty + 12;
  switch (tpl.legMode) {
    case 'stand':
      drawBootLeg(pc, tx + 4, hipY, tx + 3, 47, true);
      drawBootLeg(pc, tx + 9, hipY, tx + 10, 47, false);
      break;
    case 'stride_a':
      drawBootLeg(pc, tx + 5, hipY, tx - 2, 47, true);
      drawBootLeg(pc, tx + 9, hipY, tx + 14, 47, false);
      break;
    case 'stride_b':
      drawBootLeg(pc, tx + 5, hipY, tx + 2, 47, true);
      drawBootLeg(pc, tx + 9, hipY, tx + 12, 44, false);
      break;
    case 'pass_a':
      drawBootLeg(pc, tx + 6, hipY, tx + 5, 47, true);
      drawBootLeg(pc, tx + 9, hipY, tx + 10, 42, false);
      break;
    case 'stride_c':
      drawBootLeg(pc, tx + 8, hipY, tx + 14, 47, true);
      drawBootLeg(pc, tx + 5, hipY, tx - 2, 47, false);
      break;
    case 'stride_d':
      drawBootLeg(pc, tx + 8, hipY, tx + 11, 44, true);
      drawBootLeg(pc, tx + 5, hipY, tx + 2, 47, false);
      break;
    case 'pass_b':
      drawBootLeg(pc, tx + 7, hipY, tx + 8, 42, true);
      drawBootLeg(pc, tx + 5, hipY, tx + 5, 47, false);
      break;
    case 'jump_up':
      drawBootLeg(pc, tx + 4, hipY, tx, 44, true);
      drawBootLeg(pc, tx + 10, hipY, tx + 14, 39, false);
      break;
    case 'jump_mid':
      drawBootLeg(pc, tx + 4, hipY, tx - 1, 42, true);
      drawBootLeg(pc, tx + 10, hipY, tx + 14, 41, false);
      break;
    case 'jump_down':
      drawBootLeg(pc, tx + 4, hipY, tx + 2, 45, true);
      drawBootLeg(pc, tx + 10, hipY, tx + 12, 44, false);
      break;
    case 'win':
      drawBootLeg(pc, tx + 4, hipY, tx + 2, 47, true);
      drawBootLeg(pc, tx + 10, hipY, tx + 11, 47, false);
      break;
    case 'sit':
      drawBootLeg(pc, tx + 5, hipY, tx + 12, 47, true);
      drawBootLeg(pc, tx + 7, hipY + 1, tx + 15, 47, false);
      break;
  }
}

const PARCEL_ROWS: readonly string[] = [
  '....kkkkkkkkkk....',
  '...kTTTTTTTTTTk...',
  '..kTTRRRRRRTTTTk..',
  '.kTTTTRRTTTTTTTTk.',
  'kGGGGGGGGGGGGGGGGk',
  'kGGGGRRRRRRRRGGGGk',
  'kGGGGRCCCCCCGGGGSk',
  'kGGGGGRRRRRRGGGGSk',
  'kGGGGGGGttGGGGGGSk',
  'kGGGGGGGttGGGGGGSk',
  'kGGGGGGGttGGGGGGSk',
  'kGGGGGGGttGGGGGGSk',
  'kSSSSGGGttGGGSSSSk',
  '.kSSSSSSSSSSSSSSk.',
  '..kkkkkkkkkkkkkk..',
];

const PARCEL_COLORS: Readonly<Record<string, string>> = {
  k: PALETTE.ink,
  T: PALETTE.parcelTop,
  G: PALETTE.parcelGold,
  S: PALETTE.parcelShade,
  R: PALETTE.parcelRibbon,
  t: PALETTE.parcelTeal,
  C: PALETTE.auraCream,
};

function drawPickupSprites(
  reg: TextureRegistry
): { pickupKey: string | null; pickupGlowKey: string | null; carriedParcelKey: string | null } {
  const pickupKey = reg.createCanvas('pickup', 20, 20, (pc) => {
    pc.drawAscii(PARCEL_ROWS, PARCEL_COLORS, 1, 2);
    // Crisp top corner highlight
    pc.px(4, 3, PALETTE.auraCream);
    pc.px(5, 3, PALETTE.auraCream);
  });

  const pickupGlowKey = reg.createCanvas('pickup_glow', 32, 32, (pc) => {
    // Stepped concentric pixel aura + 4-point star sparkles
    pc.disc(16, 16, 13, 'rgba(255, 228, 122, 0.14)');
    pc.disc(16, 16, 9, 'rgba(255, 228, 122, 0.24)');
    pc.disc(16, 16, 6, 'rgba(255, 248, 207, 0.34)');
    pc.hline(4, 16, 24, 'rgba(255, 248, 207, 0.45)');
    pc.vline(16, 4, 24, 'rgba(255, 248, 207, 0.45)');
    pc.px(7, 7, PALETTE.auraCream);
    pc.px(25, 8, PALETTE.auraGold);
    pc.px(8, 24, PALETTE.auraGold);
    pc.px(24, 25, PALETTE.auraCream);
  });

  const carriedParcelKey = reg.createCanvas('carried_parcel', 14, 12, (pc) => {
    pc.rect(0, 1, 13, 10, PALETTE.ink);
    pc.rect(1, 2, 11, 2, PALETTE.parcelTop);
    pc.rect(1, 4, 11, 6, PALETTE.parcelGold);
    pc.rect(1, 8, 11, 2, PALETTE.parcelShade);
    pc.rect(5, 2, 3, 8, PALETTE.parcelRibbon);
    pc.px(6, 5, PALETTE.auraCream);
  });

  return { pickupKey, pickupGlowKey, carriedParcelKey };
}

function drawSteamSprites(reg: TextureRegistry): {
  steamDeviceKey: string | null;
  steamPlumes: string[];
} {
  // 36x58: Heavy bolted iron steam stack + hazard stripes + tall advance warning semaphore pole
  const steamDeviceKey = reg.createCanvas('steam_device', 36, 58, (pc) => {
    // Tall warning mast on the left side of the valve so it's readable from far away
    pc.rect(4, 8, 4, 50, PALETTE.ink);
    pc.rect(5, 9, 2, 48, PALETTE.steamSteel);
    pc.rect(2, 16, 8, 3, PALETTE.ink);
    pc.rect(3, 17, 6, 1, PALETTE.hazardYellow);
    // Warning beacon housing at top of mast (light overlay drawn dynamically in art.ts)
    pc.rect(1, 2, 10, 10, PALETTE.ink);
    pc.rect(2, 3, 8, 8, PALETTE.steamIron);
    pc.rect(3, 4, 6, 6, PALETTE.warnAmber);
    // Horizontal cross-pipe connecting mast to main riser
    pc.rect(7, 36, 8, 5, PALETTE.ink);
    pc.rect(8, 37, 6, 3, PALETTE.steamSteel);

    // Main steam boiler base & vertical nozzle (centered around x = 22)
    pc.rect(12, 38, 20, 20, PALETTE.ink);
    pc.rect(13, 39, 18, 18, PALETTE.steamIron);
    pc.rect(14, 40, 16, 3, PALETTE.steamSteel);
    // Hazard yellow-black chevron plate on front of boiler
    pc.rect(14, 46, 16, 6, PALETTE.hazardYellow);
    for (let sx = 14; sx < 30; sx += 4) {
      pc.rect(sx, 46, 2, 6, PALETTE.ink);
    }
    // Pressure dial gauge
    pc.disc(22, 42, 3, PALETTE.ink);
    pc.disc(22, 42, 2, PALETTE.auraCream);
    pc.px(23, 41, PALETTE.warnRed);

    // Flared steam exhaust nozzle (top at y = 24)
    pc.rect(15, 26, 14, 13, PALETTE.ink);
    pc.rect(16, 27, 12, 11, PALETTE.steamSteel);
    pc.rect(18, 27, 4, 11, PALETTE.roofRightRim);
    pc.rect(13, 24, 18, 4, PALETTE.ink);
    pc.rect(14, 25, 16, 2, PALETTE.steamBrass);
  });

  const steamPlumes: string[] = [];
  for (let frameIdx = 0; frameIdx < 4; frameIdx++) {
    const key = reg.createCanvas(`steam_plume_${frameIdx}`, 48, 128, (pc) => {
      // High-velocity bright core jet tapering upward into turbulent puffs
      const sway = frameIdx % 2 === 0 ? -1 : 1;
      for (let row = 0; row < 120; row += 2) {
        const t = row / 120; // 0 = top, 1 = nozzle bottom
        const cy = 8 + row;
        const radius = Math.round(5 + (1 - t) * 11 + Math.sin(t * 14 + frameIdx * 1.6) * 3);
        const cx = 24 + Math.round(Math.sin(t * 9 + frameIdx * 1.7) * (2.5 + (1 - t) * 3) + sway);
        pc.disc(cx - 1, cy, radius, PALETTE.steamEdge);
        pc.disc(cx + 1, cy - 1, Math.max(2, radius - 2), PALETTE.steamMid);
        if (t > 0.2) {
          pc.disc(cx, cy, Math.max(1, radius - 4), PALETTE.steamCore);
        }
      }
      // Crisp stray puff pixels near edges
      for (let i = 0; i < 14; i++) {
        const px = 10 + Math.floor(hash2i(i, frameIdx + 10) * 28);
        const py = 6 + Math.floor(hash2i(i + 50, frameIdx) * 95);
        pc.rect(px, py, 2, 2, i % 3 === 0 ? PALETTE.steamCore : PALETTE.steamMid);
      }
    });
    if (key) steamPlumes.push(key);
  }

  return { steamDeviceKey, steamPlumes };
}

function drawStationSprite(reg: TextureRegistry): string | null {
  // 164x106: Train Seven rooftop terminal canopy + clock + "7" badge + waiting locomotive nose
  return reg.createCanvas('station', 164, 106, (pc) => {
    // Platform deck sitting flush at bottom (y = 96..106)
    pc.rect(2, 95, 160, 11, PALETTE.ink);
    pc.rect(3, 96, 158, 3, PALETTE.roofParapetTop);
    pc.rect(3, 99, 158, 6, PALETTE.stationSteel);
    for (let x = 8; x < 158; x += 12) {
      pc.rect(x, 100, 5, 4, PALETTE.roofNavyDeep);
    }

    // Iron support pillars
    const pillars = [12, 56, 106, 148];
    for (const px of pillars) {
      pc.rect(px, 34, 6, 62, PALETTE.ink);
      pc.rect(px + 1, 35, 4, 60, PALETTE.stationIron);
      pc.vline(px + 4, 35, 60, PALETTE.stationSteel);
      // Diagonal truss brackets
      pc.rect(px - 3, 36, 12, 3, PALETTE.stationSteel);
    }

    // Back station concourse wall & glowing arched windows
    pc.rect(18, 44, 88, 51, PALETTE.stationIron);
    for (let wx = 24; wx <= 86; wx += 18) {
      pc.rect(wx, 52, 12, 24, PALETTE.ink);
      pc.rect(wx + 1, 53, 10, 22, PALETTE.winAmberMid);
      pc.rect(wx + 2, 54, 8, 12, PALETTE.winAmberBright);
      pc.vline(wx + 6, 53, 22, PALETTE.ink);
      pc.hline(wx + 1, 63, 10, PALETTE.ink);
    }

    // Waiting Train Seven locomotive nose docked on right half of platform (x = 98..158)
    pc.rect(96, 52, 62, 43, PALETTE.ink);
    pc.rect(98, 54, 58, 38, PALETTE.trainBody);
    pc.rect(98, 54, 58, 5, PALETTE.trainRoof);
    pc.hline(98, 53, 58, PALETTE.stationCanopyRim);
    // Crimson Train Seven livery stripe
    pc.rect(98, 76, 58, 5, PALETTE.trainStripe);
    // Cab front windshield & passenger window glowing warm
    pc.rect(102, 60, 14, 13, PALETTE.ink);
    pc.rect(103, 61, 12, 11, PALETTE.trainWindow);
    pc.rect(104, 62, 10, 5, PALETTE.trainWindowHot);
    pc.rect(122, 61, 14, 11, PALETTE.trainWindow);
    pc.rect(140, 61, 12, 11, PALETTE.trainWindow);
    // Bright brass headlight on front nose
    pc.disc(99, 82, 4, PALETTE.ink);
    pc.disc(99, 82, 3, PALETTE.trainHeadlight);
    // Stylized "7" emblem on locomotive side
    pc.rect(104, 83, 6, 2, PALETTE.stationLantern);
    pc.px(108, 85, PALETTE.stationLantern);
    pc.px(107, 86, PALETTE.stationLantern);
    pc.px(106, 87, PALETTE.stationLantern);
    pc.px(106, 88, PALETTE.stationLantern);

    // Pitched arched station canopy roof (y = 14..36)
    pc.rect(4, 24, 152, 12, PALETTE.ink);
    pc.rect(6, 25, 148, 9, PALETTE.stationCanopy);
    pc.rect(14, 18, 132, 7, PALETTE.stationCanopy);
    pc.rect(30, 13, 100, 6, PALETTE.stationCanopy);
    // Sunlit peach rim along canopy ridges
    pc.hline(30, 13, 100, PALETTE.stationCanopyRim);
    pc.hline(14, 18, 16, PALETTE.stationCanopyRim);
    pc.hline(130, 18, 16, PALETTE.stationCanopyRim);
    pc.hline(6, 24, 148, PALETTE.stationCanopyRim);

    // Central Station Clock + "7" Arch Crest
    pc.disc(78, 24, 10, PALETTE.ink);
    pc.disc(78, 24, 8, PALETTE.steamBrass);
    pc.disc(78, 24, 6, PALETTE.stationClock);
    pc.vline(78, 20, 4, PALETTE.ink);
    pc.hline(78, 24, 4, PALETTE.ink);

    // Hanging warm amber lanterns under canopy
    for (const lx of [34, 78, 124]) {
      pc.vline(lx, 35, 4, PALETTE.ink);
      pc.rect(lx - 2, 39, 5, 6, PALETTE.ink);
      pc.rect(lx - 1, 40, 3, 4, PALETTE.stationLantern);
    }

    // Trackside semaphore signal post on far left (x = 4)
    pc.rect(4, 52, 3, 43, PALETTE.ink);
    pc.rect(2, 46, 7, 10, PALETTE.ink);
    pc.rect(3, 47, 5, 8, PALETTE.stationSteel);
    pc.rect(4, 48, 3, 3, PALETTE.stationEmerald);
  });
}

function drawRoofFacadesAndTrims(reg: TextureRegistry): {
  roofFacades: string[];
  roofTrims: string[];
} {
  const roofFacades: string[] = [];
  const roofTrims: string[] = [];

  for (let variant = 0; variant < 3; variant++) {
    const facadeKey = reg.createCanvas(`roof_facade_${variant}`, 128, 128, (pc) => {
      // Deep ink-navy base
      pc.rect(0, 0, 128, 128, variant === 2 ? PALETTE.roofNavyDeep : PALETTE.roofInk);

      // Subtle pixel brick/stone courses
      for (let by = 0; by < 128; by += 6) {
        pc.hline(0, by, 128, PALETTE.roofNavyMortar);
        const rowOffset = ((by / 6) & 1) * 6;
        for (let bx = rowOffset; bx < 128; bx += 12) {
          const shade = hash2i(bx + variant * 17, by);
          if (shade > 0.62) {
            pc.rect(bx + 1, by + 1, 10, 4, PALETTE.roofNavyMid);
          } else if (shade < 0.25) {
            pc.rect(bx + 1, by + 1, 10, 4, PALETTE.roofNavyDeep);
          }
          pc.vline(bx, by, 6, PALETTE.roofNavyMortar);
        }
      }

      // Vertical architectural pilasters & drainpipe
      if (variant === 0) {
        pc.rect(60, 0, 4, 128, PALETTE.roofNavyBrick);
        pc.vline(63, 0, 128, PALETTE.roofRightRim);
      } else if (variant === 1) {
        pc.rect(2, 0, 3, 128, PALETTE.roofLedge);
        pc.rect(122, 0, 4, 128, PALETTE.roofNavyDeep);
      } else {
        pc.rect(30, 0, 3, 128, PALETTE.roofNavyBrick);
        pc.rect(94, 0, 3, 128, PALETTE.roofNavyBrick);
      }

      // Horizontal floor ledges
      pc.hline(0, 42, 128, PALETTE.roofLedge);
      pc.hline(0, 43, 128, PALETTE.roofParapetShadow);
      pc.hline(0, 86, 128, PALETTE.roofLedge);
      pc.hline(0, 87, 128, PALETTE.roofParapetShadow);

      // Subdued amber & dark-slate windows (sparser & softer so UI, courier & pickups stand out)
      const winW = variant === 2 ? 11 : 13;
      const winH = variant === 1 ? 19 : 17;
      for (let row = 0; row < 3; row++) {
        const wy = 12 + row * 42;
        for (let col = 0; col < 4; col++) {
          // Break up rigid repetition across variants
          if (variant === 1 && row === 1 && (col === 1 || col === 2)) continue;
          if (variant === 2 && col === 2 && row !== 1) continue;

          const wx = 10 + col * 30;
          const roll = hash2i(col + variant * 13, row + variant * 7);
          const lit = roll > 0.72;

          pc.rect(wx - 1, wy - 1, winW + 2, winH + 2, PALETTE.winFrame);
          pc.rect(wx - 2, wy + winH + 1, winW + 4, 2, PALETTE.winSill);

          if (lit) {
            pc.rect(wx, wy, winW, winH, PALETTE.winAmberDeep);
            pc.rect(wx + 1, wy + 1, winW - 2, winH - 3, PALETTE.winAmberMid);
            pc.rect(wx + 2, wy + 2, winW - 4, Math.floor(winH * 0.45), PALETTE.winAmberBright);
            if (roll > 0.90) {
              pc.rect(wx + 3, wy + 3, winW - 6, 3, PALETTE.winAmberCore);
            }
          } else {
            pc.rect(wx, wy, winW, winH, PALETTE.winDim);
            pc.rect(wx + 1, wy + 1, winW - 3, winH - 3, PALETTE.winDimPane);
            // Subtle upper blind/shade on some unlit windows
            if (roll > 0.42) {
              pc.rect(wx + 1, wy + 1, winW - 2, 4, PALETTE.roofNavyMid);
            }
          }
          // Window cross mullions
          pc.vline(wx + Math.floor(winW / 2), wy, winH, PALETTE.winFrame);
          pc.hline(wx, wy + Math.floor(winH / 2), winW, PALETTE.winFrame);
        }
      }
    });
    if (facadeKey) roofFacades.push(facadeKey);

    // 128x16 POT tileable rooftop parapet trim (top edge has high-readability sunlit peach highlight)
    const trimKey = reg.createCanvas(`roof_trim_${variant}`, 128, 16, (pc) => {
      pc.rect(0, 0, 128, 12, PALETTE.roofNavyBrick);
      pc.hline(0, 0, 128, PALETTE.roofParapetTop);
      pc.hline(0, 1, 128, PALETTE.roofParapetTop);
      pc.hline(0, 2, 128, PALETTE.roofParapetBevel);
      for (let x = 0; x < 128; x += 16) {
        pc.vline(x, 2, 5, PALETTE.roofNavyMortar);
        if (variant === 1 && (x / 16) % 2 === 0) {
          pc.rect(x + 2, 0, 10, 2, PALETTE.sunCore);
        }
      }
      pc.hline(0, 6, 128, PALETTE.roofLedge);
      pc.hline(0, 7, 128, PALETTE.roofParapetShadow);
      pc.rect(0, 8, 128, 4, PALETTE.roofParapetShadow);
      pc.rect(0, 12, 128, 4, PALETTE.roofInk);
    });
    if (trimKey) roofTrims.push(trimKey);
  }

  return { roofFacades, roofTrims };
}

function drawRooftopProps(reg: TextureRegistry): SpriteAtlas['props'] {
  const waterTower = reg.createCanvas('prop_water_tower', 36, 48, (pc) => {
    // Stilts
    pc.rect(7, 28, 3, 20, PALETTE.ink);
    pc.rect(26, 28, 3, 20, PALETTE.ink);
    pc.rect(16, 28, 3, 20, PALETTE.roofNavyDeep);
    // Cross braces
    for (let i = 0; i < 16; i++) {
      pc.px(9 + i, 30 + i, PALETTE.roofLedge);
      pc.px(25 - i, 30 + i, PALETTE.roofLedge);
    }
    // Wooden barrel tank
    pc.rect(5, 10, 26, 19, PALETTE.ink);
    pc.rect(6, 11, 24, 17, PALETTE.roofNavyBrick);
    pc.rect(24, 11, 6, 17, PALETTE.roofRightRim);
    pc.hline(6, 15, 24, PALETTE.steamIron);
    pc.hline(6, 22, 24, PALETTE.steamIron);
    // Conical roof with sunset rim on right
    for (let ry = 0; ry < 9; ry++) {
      const half = 2 + Math.floor((ry * 12) / 8);
      pc.hline(18 - half, 2 + ry, half * 2, PALETTE.roofNavyMid);
      pc.hline(18, 2 + ry, half, PALETTE.roofParapetBevel);
    }
    pc.px(18, 1, PALETTE.roofParapetTop);
  });

  const acUnit = reg.createCanvas('prop_ac_unit', 26, 18, (pc) => {
    pc.rect(1, 2, 24, 16, PALETTE.ink);
    pc.rect(2, 3, 22, 14, PALETTE.roofNavyBrick);
    pc.hline(2, 3, 22, PALETTE.roofRightRim);
    pc.disc(9, 10, 4, PALETTE.ink);
    pc.disc(9, 10, 3, PALETTE.steamSteel);
    pc.hline(6, 10, 6, PALETTE.ink);
    pc.vline(9, 7, 6, PALETTE.ink);
    for (let ly = 5; ly <= 13; ly += 3) {
      pc.hline(16, ly, 6, PALETTE.roofNavyMortar);
    }
  });

  const chimney = reg.createCanvas('prop_chimney', 16, 28, (pc) => {
    pc.rect(2, 4, 12, 24, PALETTE.ink);
    pc.rect(3, 5, 10, 23, PALETTE.roofNavyMid);
    pc.vline(12, 5, 23, PALETTE.roofRightRim);
    pc.rect(1, 2, 14, 4, PALETTE.ink);
    pc.rect(2, 3, 12, 2, PALETTE.roofParapetBevel);
  });

  const antenna = reg.createCanvas('prop_antenna', 14, 42, (pc) => {
    pc.vline(7, 4, 38, PALETTE.ink);
    pc.vline(6, 12, 30, PALETTE.roofNavyBrick);
    pc.hline(3, 12, 8, PALETTE.roofRightRim);
    pc.hline(2, 20, 10, PALETTE.roofRightRim);
    pc.hline(4, 28, 6, PALETTE.roofLedge);
    pc.rect(6, 2, 3, 3, PALETTE.warnRed);
  });

  const vents: string[] = [];
  for (let frame = 0; frame < 3; frame++) {
    const key = reg.createCanvas(`prop_vent_${frame}`, 16, 16, (pc) => {
      pc.rect(3, 9, 10, 7, PALETTE.ink);
      pc.rect(4, 10, 8, 5, PALETTE.roofNavyBrick);
      pc.disc(8, 6, 5, PALETTE.ink);
      pc.disc(8, 6, 4, PALETTE.roofLedge);
      // Rotating turbine fin slats
      const shift = frame;
      for (let x = 5 + (shift % 2); x <= 11; x += 3) {
        pc.vline(x, 3, 6, PALETTE.roofRightRim);
      }
      pc.hline(5, 2, 6, PALETTE.roofParapetTop);
    });
    if (key) vents.push(key);
  }

  return { waterTower, acUnit, chimney, antenna, vents };
}

export function bakeSpriteAtlas(reg: TextureRegistry): SpriteAtlas {
  const courierEntries = {} as Record<CourierPose, CourierPoseSpec>;
  const poses = Object.keys(POSE_TEMPLATES) as CourierPose[];

  for (const pose of poses) {
    const tpl = POSE_TEMPLATES[pose];
    const key = reg.createCanvas(`courier_${pose}`, 32, 50, (pc) => {
      drawCourierPose(pc, tpl);
    });
    courierEntries[pose] = {
      key: key ?? '',
      scarfAnchorX: tpl.scarfAnchorX,
      scarfAnchorY: tpl.scarfAnchorY,
      parcelAnchorX: tpl.parcelAnchorX,
      parcelAnchorY: tpl.parcelAnchorY,
    };
  }

  const { pickupKey, pickupGlowKey, carriedParcelKey } = drawPickupSprites(reg);
  const { steamDeviceKey, steamPlumes } = drawSteamSprites(reg);
  const stationKey = drawStationSprite(reg);
  const { roofFacades, roofTrims } = drawRoofFacadesAndTrims(reg);
  const props = drawRooftopProps(reg);

  return {
    courier: courierEntries,
    pickupKey,
    pickupGlowKey,
    carriedParcelKey,
    steamDeviceKey,
    steamPlumes,
    stationKey,
    roofFacades,
    roofTrims,
    props,
  };
}
