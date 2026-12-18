import Phaser from 'phaser';
import { BackdropManager } from './art/backdrop';
import { PALETTE, TextureRegistry, clamp, hash1i } from './art/palette';
import { CourierPose, SpriteAtlas, bakeSpriteAtlas } from './art/sprites';

export type ArtPhase = 'menu' | 'playing' | 'paused' | 'won' | 'lost';

export interface ArtRoof {
  readonly x: number;
  readonly y: number;
  readonly width: number;
}

export interface ArtPickup {
  readonly x: number;
  readonly y: number;
}

export interface ArtFrame {
  readonly width: number;
  readonly height: number;
  readonly scale: number;
  readonly originX: number;
  readonly groundY: number;
  readonly timeMs: number;
  readonly playerX: number;
  readonly playerY: number;
  readonly vy: number;
  readonly grounded: boolean;
  readonly carrying: boolean;
  readonly boosted: boolean;
  readonly roofs: readonly ArtRoof[];
  readonly pickups: readonly ArtPickup[];
  readonly stationX: number;
  readonly steamX: number;
  readonly steamVisible: boolean;
  readonly phase: ArtPhase;
}

export interface ArtRenderer {
  draw(frame: ArtFrame): void;
  dispose(): void;
}

interface GhostSample {
  x: number;
  y: number;
  pose: CourierPose;
}

let nextArtInstanceId = 1;

function findRoofSurface(
  roofs: readonly ArtRoof[],
  worldX: number
): { y: number; rightEdgeOffset: number } {
  for (let i = 0; i < roofs.length; i++) {
    const r = roofs[i];
    if (!r) continue;
    const right = r.x + r.width;
    if (worldX >= r.x - 16 && worldX <= right + 16) {
      return { y: r.y, rightEdgeOffset: right - worldX };
    }
  }
  let nearestDist = Infinity;
  let nearestY = 0;
  for (let i = 0; i < roofs.length; i++) {
    const r = roofs[i];
    if (!r) continue;
    const center = r.x + r.width * 0.5;
    const dist = Math.abs(worldX - center);
    if (dist < nearestDist) {
      nearestDist = dist;
      nearestY = r.y;
    }
  }
  return { y: nearestY, rightEdgeOffset: 999 };
}

function hidePool<T extends Phaser.GameObjects.GameObject & Phaser.GameObjects.Components.Visible>(
  pool: readonly T[],
  usedCount: number
): void {
  for (let i = usedCount; i < pool.length; i++) {
    const item = pool[i];
    if (item && item.visible) {
      item.setVisible(false);
    }
  }
}

export function createArt(scene: Phaser.Scene): ArtRenderer {
  const instancePrefix = `__t7_art_${nextArtInstanceId++}_`;
  const reg = new TextureRegistry(scene, instancePrefix);
  const atlas: SpriteAtlas = bakeSpriteAtlas(reg);
  const backdrop = new BackdropManager(scene, reg);

  // Pooled scene objects
  const roofFacades: Phaser.GameObjects.TileSprite[] = [];
  const roofFacadeKeys: string[] = [];
  const roofTrims: Phaser.GameObjects.TileSprite[] = [];
  const roofTrimKeys: string[] = [];
  const propImgs: Phaser.GameObjects.Image[] = [];
  const pickupGlowImgs: Phaser.GameObjects.Image[] = [];
  const pickupImgs: Phaser.GameObjects.Image[] = [];
  const boostGhosts: Phaser.GameObjects.Image[] = [];

  const roofEdgeGfx = scene.add.graphics().setDepth(10.5);
  const stationImg = atlas.stationKey
    ? scene.add.image(0, 0, atlas.stationKey).setOrigin(0.5, 1).setDepth(11)
    : null;
  const steamDeviceImg = atlas.steamDeviceKey
    ? scene.add.image(0, 0, atlas.steamDeviceKey).setOrigin(0.5, 1).setDepth(12)
    : null;
  const steamPlumeImg =
    atlas.steamPlumes.length > 0
      ? scene.add
          .image(0, 0, atlas.steamPlumes[0]!)
          .setOrigin(0.5, 1)
          .setDepth(12.2)
          .setVisible(false)
      : null;
  const overlayGfx = scene.add.graphics().setDepth(12.5);

  const playerImg = scene.add
    .image(0, 0, atlas.courier.idle_0.key)
    .setOrigin(0.5, 1)
    .setDepth(14);
  const carriedImg = atlas.carriedParcelKey
    ? scene.add.image(0, 0, atlas.carriedParcelKey).setOrigin(0.5, 0.5).setDepth(14.2)
    : null;
  const courierFxGfx = scene.add.graphics().setDepth(14.4);

  for (let i = 0; i < 3; i++) {
    const ghost = scene.add
      .image(0, 0, atlas.courier.run_0.key)
      .setOrigin(0.5, 1)
      .setDepth(13.6 - i * 0.1)
      .setVisible(false);
    boostGhosts.push(ghost);
  }

  let disposed = false;
  let lastPlayerX: number | null = null;
  let stillPlayingFrames = 0;
  let lastPose: CourierPose = 'idle_0';
  let lastGhostTime = -1;
  const ghostTrail: GhostSample[] = [];

  function acquireRoofFacade(idx: number, key: string): Phaser.GameObjects.TileSprite {
    let ts = roofFacades[idx];
    if (!ts) {
      ts = scene.add.tileSprite(0, 0, 128, 128, key).setOrigin(0, 0).setDepth(10);
      roofFacades.push(ts);
      roofFacadeKeys.push(key);
    } else if (roofFacadeKeys[idx] !== key) {
      ts.setTexture(key);
      roofFacadeKeys[idx] = key;
    }
    ts.setVisible(true);
    return ts;
  }

  function acquireRoofTrim(idx: number, key: string): Phaser.GameObjects.TileSprite {
    let ts = roofTrims[idx];
    if (!ts) {
      ts = scene.add.tileSprite(0, 0, 128, 16, key).setOrigin(0, 0).setDepth(10.2);
      roofTrims.push(ts);
      roofTrimKeys.push(key);
    } else if (roofTrimKeys[idx] !== key) {
      ts.setTexture(key);
      roofTrimKeys[idx] = key;
    }
    ts.setVisible(true);
    return ts;
  }

  function acquirePropImg(idx: number, key: string): Phaser.GameObjects.Image {
    let img = propImgs[idx];
    if (!img) {
      img = scene.add.image(0, 0, key).setOrigin(0.5, 1).setDepth(10.1);
      propImgs.push(img);
    } else if (img.texture.key !== key) {
      img.setTexture(key);
    }
    img.setVisible(true);
    return img;
  }

  function acquirePickupPair(
    idx: number
  ): { glow: Phaser.GameObjects.Image | null; parcel: Phaser.GameObjects.Image | null } {
    let glow = pickupGlowImgs[idx] ?? null;
    if (!glow && atlas.pickupGlowKey) {
      glow = scene.add.image(0, 0, atlas.pickupGlowKey).setOrigin(0.5, 0.5).setDepth(13);
      pickupGlowImgs.push(glow);
    }
    if (glow) glow.setVisible(true);

    let parcel = pickupImgs[idx] ?? null;
    if (!parcel && atlas.pickupKey) {
      parcel = scene.add.image(0, 0, atlas.pickupKey).setOrigin(0.5, 0.5).setDepth(13.2);
      pickupImgs.push(parcel);
    }
    if (parcel) parcel.setVisible(true);
    return { glow, parcel };
  }

  function selectCourierPose(frame: ArtFrame): CourierPose {
    if (frame.phase === 'won') {
      return 'won';
    }
    if (frame.phase === 'lost') {
      return 'lost';
    }
    if (frame.phase === 'paused') {
      return lastPose;
    }
    if (!frame.grounded) {
      if (frame.vy < -55) return 'jump_rise';
      if (frame.vy > 75) return 'jump_fall';
      return 'jump_apex';
    }
    if (frame.phase === 'menu') {
      return Math.floor(frame.timeMs / 460) % 2 === 0 ? 'idle_0' : 'idle_1';
    }

    // Playing on ground: detect real stillness only after sustained zero dx
    if (lastPlayerX !== null && Math.abs(frame.playerX - lastPlayerX) < 0.02) {
      stillPlayingFrames++;
    } else {
      stillPlayingFrames = 0;
    }
    if (stillPlayingFrames > 4) {
      return Math.floor(frame.timeMs / 420) % 2 === 0 ? 'idle_0' : 'idle_1';
    }

    const cadenceDiv = frame.boosted ? 18 : 24;
    const distanceDriven =
      lastPlayerX !== null && Math.abs(frame.playerX - lastPlayerX) > 0.05
        ? Math.floor(Math.abs(frame.playerX) / cadenceDiv)
        : Math.floor(frame.timeMs / (frame.boosted ? 70 : 95));
    const runIdx = ((distanceDriven % 6) + 6) % 6;
    return `run_${runIdx}` as CourierPose;
  }

  function drawRoofsAndProps(frame: ArtFrame): void {
    const { width, height, scale, originX, groundY, timeMs, roofs } = frame;
    roofEdgeGfx.clear();

    let usedRoofs = 0;
    let usedProps = 0;
    const tSec = timeMs * 0.001;

    for (let i = 0; i < roofs.length; i++) {
      const roof = roofs[i];
      if (!roof || roof.width <= 0) continue;

      const rx = originX + roof.x * scale;
      const rw = roof.width * scale;
      if (rx + rw < -40 || rx > width + 40) continue;

      const ry = groundY + roof.y * scale;
      const rh = Math.ceil(height - ry);
      if (rh <= 0) continue;

      const seed = Math.round(roof.x * 0.25);
      const variant = Math.abs(seed) % Math.max(1, atlas.roofFacades.length);
      const facadeKey = atlas.roofFacades[variant] ?? atlas.roofFacades[0];
      const trimKey = atlas.roofTrims[variant] ?? atlas.roofTrims[0];
      if (!facadeKey || !trimKey) continue;

      const snapX = Math.round(rx);
      const snapY = Math.round(ry);
      const snapW = Math.max(2, Math.round(rw));

      const facade = acquireRoofFacade(usedRoofs, facadeKey);
      facade.setPosition(snapX, snapY);
      if (facade.width !== snapW || facade.height !== rh) {
        facade.setSize(snapW, rh);
      }
      facade.setTileScale(scale, scale);
      facade.tilePositionX = Math.abs(seed * 19) % 128;

      const trimH = Math.max(4, Math.round(16 * scale));
      const trim = acquireRoofTrim(usedRoofs, trimKey);
      trim.setPosition(snapX, Math.round(snapY - 2 * scale));
      if (trim.width !== snapW || trim.height !== trimH) {
        trim.setSize(snapW, trimH);
      }
      trim.setTileScale(scale, scale);
      trim.tilePositionX = Math.abs(seed * 13) % 128;

      // Crisp dark-ink borders & sunset rim for unambiguous gap edge clarity
      const borderW = Math.max(2, Math.round(2.5 * scale));
      const rimW = Math.max(1, Math.round(1.5 * scale));
      roofEdgeGfx.fillStyle(0x070a14, 1);
      roofEdgeGfx.fillRect(snapX, snapY, borderW, rh);
      roofEdgeGfx.fillRect(snapX + snapW - borderW, snapY, borderW, rh);
      // Cool bevel on left drop-off edge & warm sunset rim on right edge
      roofEdgeGfx.fillStyle(0x3b4d7a, 0.75);
      roofEdgeGfx.fillRect(snapX + 1, snapY, rimW, rh);
      roofEdgeGfx.fillStyle(0x8c6882, 0.9);
      roofEdgeGfx.fillRect(snapX + snapW - borderW, snapY, rimW, rh);
      // Bright peach top corner cap
      roofEdgeGfx.fillStyle(0xf5b878, 1);
      roofEdgeGfx.fillRect(snapX, Math.round(snapY - 2 * scale), snapW, Math.max(2, Math.round(2 * scale)));

      usedRoofs++;

      // Deterministic rooftop silhouette props (kept clear of player menu spot, steam, & station)
      if (roof.width >= 96) {
        const slots = Math.min(3, Math.floor((roof.width - 40) / 88));
        for (let s = 0; s < slots; s++) {
          const frac = (s + 0.5) / slots;
          const propWorldX = roof.x + 28 + frac * (roof.width - 56);
          if (Math.abs(propWorldX - frame.steamX) < 52) continue;
          if (Math.abs(propWorldX - frame.stationX) < 105) continue;
          if (frame.phase === 'menu' && Math.abs(propWorldX - frame.playerX) < 42) continue;

          const roll = hash1i(Math.round(roof.x) + s * 47);
          let key: string | null = null;
          let pw = 16;
          let ph = 16;

          if (roll < 0.22 && atlas.props.waterTower) {
            key = atlas.props.waterTower;
            pw = 36;
            ph = 48;
          } else if (roll < 0.48 && atlas.props.acUnit) {
            key = atlas.props.acUnit;
            pw = 26;
            ph = 18;
          } else if (roll < 0.72 && atlas.props.vents.length > 0) {
            const vIdx = Math.floor(tSec * 8 + s) % atlas.props.vents.length;
            key = atlas.props.vents[vIdx] ?? null;
            pw = 16;
            ph = 16;
          } else if (roll < 0.88 && atlas.props.chimney) {
            key = atlas.props.chimney;
            pw = 16;
            ph = 28;
          } else if (atlas.props.antenna) {
            key = atlas.props.antenna;
            pw = 14;
            ph = 42;
          }

          if (!key) continue;
          const propScreenX = originX + propWorldX * scale;
          if (propScreenX < -48 || propScreenX > width + 48) continue;

          const img = acquirePropImg(usedProps, key);
          img.setPosition(Math.round(propScreenX), Math.round(snapY - 1 * scale));
          img.setDisplaySize(Math.round(pw * scale), Math.round(ph * scale));
          usedProps++;
        }
      }
    }

    hidePool(roofFacades, usedRoofs);
    hidePool(roofTrims, usedRoofs);
    hidePool(propImgs, usedProps);
  }

  function drawStationAndSteam(frame: ArtFrame): void {
    const { width, scale, originX, groundY, timeMs, roofs } = frame;
    const tSec = timeMs * 0.001;
    overlayGfx.clear();

    // Rail Station
    if (stationImg) {
      const stScreenX = originX + frame.stationX * scale;
      if (stScreenX > -140 * scale && stScreenX < width + 140 * scale) {
        const stRoofY = findRoofSurface(roofs, frame.stationX).y;
        const stScreenY = groundY + stRoofY * scale;
        stationImg.setVisible(true);
        stationImg.setPosition(Math.round(stScreenX), Math.round(stScreenY - 1 * scale));
        stationImg.setDisplaySize(Math.round(164 * scale), Math.round(106 * scale));

        // Subtle warm lantern halos & emerald signal pulse
        const lanternPulse = 0.24 + 0.08 * Math.sin(tSec * 3.1);
        const lanternOffsets = [-48, -4, 42];
        for (const ox of lanternOffsets) {
          overlayGfx.fillStyle(0xffcf66, lanternPulse);
          overlayGfx.fillCircle(
            Math.round(stScreenX + ox * scale),
            Math.round(stScreenY - 64 * scale),
            Math.max(4, 10 * scale)
          );
        }
        // Train Seven headlight warm cone glow
        overlayGfx.fillStyle(0xfff4bd, 0.22);
        overlayGfx.fillCircle(
          Math.round(stScreenX + 17 * scale),
          Math.round(stScreenY - 24 * scale),
          Math.max(5, 11 * scale)
        );
      } else {
        stationImg.setVisible(false);
      }
    }

    // Steam Advance Warning Device + Steam Plume at steamX
    const steamScreenX = originX + frame.steamX * scale;
    const inView = steamScreenX > -64 * scale && steamScreenX < width + 64 * scale;
    if (steamDeviceImg && inView) {
      const steamSurf = findRoofSurface(roofs, frame.steamX);
      const steamScreenY = groundY + steamSurf.y * scale;
      // If steamX sits right on a roof ledge, nudge boiler inward so it rests flush on the roof
      const edgeShift = steamSurf.rightEdgeOffset < 18 ? -(18 - steamSurf.rightEdgeOffset) * scale : 0;

      // Subtle pre-eruption rattle when idle, strong shake when firing
      const rattle = frame.steamVisible ? Math.sin(tSec * 52) * 1.1 * scale : 0;
      const deviceCenterX = steamScreenX + edgeShift + rattle;
      steamDeviceImg.setVisible(true);
      steamDeviceImg.setPosition(
        Math.round(deviceCenterX),
        Math.round(steamScreenY - 1 * scale)
      );
      steamDeviceImg.setDisplaySize(Math.round(36 * scale), Math.round(58 * scale));

      // Beacon lamp position on top of left warning mast (offset from sprite center: x=-12, y=-51)
      const beaconX = Math.round(deviceCenterX - 12 * scale);
      const beaconY = Math.round(steamScreenY - 52 * scale);

      if (frame.steamVisible) {
        const fastFlash = Math.sin(tSec * 22) > 0;
        const lampColor = fastFlash ? 0xfff8cf : 0xff3b4a;
        overlayGfx.fillStyle(0xff3b4a, 0.35);
        overlayGfx.fillCircle(beaconX, beaconY, Math.max(6, 13 * scale));
        overlayGfx.fillStyle(lampColor, 1);
        overlayGfx.fillRect(
          Math.round(beaconX - 3 * scale),
          Math.round(beaconY - 3 * scale),
          Math.max(3, Math.round(6 * scale)),
          Math.max(3, Math.round(6 * scale))
        );

        if (steamPlumeImg && atlas.steamPlumes.length > 0) {
          const pIdx = Math.floor(tSec * 16) % atlas.steamPlumes.length;
          const pKey = atlas.steamPlumes[pIdx];
          if (pKey) steamPlumeImg.setTexture(pKey);
          steamPlumeImg.setVisible(true);
          steamPlumeImg.setPosition(
            Math.round(deviceCenterX + 4 * scale),
            Math.round(steamScreenY - 32 * scale)
          );
          steamPlumeImg.setDisplaySize(Math.round(48 * scale), Math.round(128 * scale));
        }
      } else {
        steamPlumeImg?.setVisible(false);
        // Advance warning pulse so the hazard device stands out early
        const warnWave = 0.5 + 0.5 * Math.sin(tSec * 7.5);
        const lampCol = warnWave > 0.45 ? 0xff9d2e : 0xff3b4a;
        overlayGfx.fillStyle(lampCol, 0.16 + warnWave * 0.24);
        overlayGfx.fillCircle(beaconX, beaconY, Math.max(5, (7 + warnWave * 5) * scale));
        overlayGfx.fillStyle(lampCol, 0.95);
        overlayGfx.fillRect(
          Math.round(beaconX - 2.5 * scale),
          Math.round(beaconY - 2.5 * scale),
          Math.max(2, Math.round(5 * scale)),
          Math.max(2, Math.round(5 * scale))
        );

        // Tiny pre-burst hiss wisps rising from nozzle
        for (let w = 0; w < 3; w++) {
          const life = (tSec * 1.4 + w * 0.33) % 1;
          const wx = deviceCenterX + (4 + Math.sin(life * 8 + w) * 3) * scale;
          const wy = steamScreenY - (35 + life * 20) * scale;
          const sz = Math.max(2, Math.round((3 - life * 1.5) * scale));
          overlayGfx.fillStyle(0xffd9bc, (1 - life) * 0.65);
          overlayGfx.fillRect(Math.round(wx), Math.round(wy), sz, sz);
        }
      }
    } else {
      steamDeviceImg?.setVisible(false);
      steamPlumeImg?.setVisible(false);
    }
  }

  function drawPickups(frame: ArtFrame): void {
    const { width, scale, originX, groundY, timeMs, pickups } = frame;
    const tSec = timeMs * 0.001;
    let used = 0;

    for (let i = 0; i < pickups.length; i++) {
      const p = pickups[i];
      if (!p) continue;
      const sx = originX + p.x * scale;
      if (sx < -36 * scale || sx > width + 36 * scale) continue;

      const bob = Math.sin(tSec * 4.2 + p.x * 0.04) * 3.0 * scale;
      const sy = groundY + p.y * scale + bob;
      const pulse = 0.88 + 0.16 * Math.sin(tSec * 5.5 + p.x * 0.07);

      const { glow, parcel } = acquirePickupPair(used);
      if (glow) {
        glow.setPosition(Math.round(sx), Math.round(sy));
        glow.setDisplaySize(Math.round(32 * scale * pulse), Math.round(32 * scale * pulse));
        glow.setAlpha(0.75 + 0.2 * Math.sin(tSec * 5.5 + p.x * 0.07));
      }
      if (parcel) {
        parcel.setPosition(Math.round(sx), Math.round(sy));
        parcel.setDisplaySize(Math.round(20 * scale), Math.round(20 * scale));
      }
      used++;
    }

    hidePool(pickupGlowImgs, used);
    hidePool(pickupImgs, used);
  }

  function drawCourier(frame: ArtFrame): void {
    const { scale, originX, groundY, timeMs, playerX, playerY, vy, grounded, carrying, boosted } =
      frame;
    const tSec = timeMs * 0.001;
    const pose = selectCourierPose(frame);
    lastPose = pose;
    const spec = atlas.courier[pose];

    const px = Math.round(originX + playerX * scale);
    const py = Math.round(groundY + playerY * scale);
    const sprW = Math.round(32 * scale);
    const sprH = Math.round(50 * scale);

    playerImg.setTexture(spec.key);
    playerImg.setPosition(px, py);
    playerImg.setDisplaySize(sprW, sprH);

    // Boost afterimage trail
    if (boosted) {
      if (lastGhostTime < 0 || Math.abs(timeMs - lastGhostTime) >= 32) {
        ghostTrail.unshift({ x: playerX, y: playerY, pose });
        if (ghostTrail.length > 3) ghostTrail.pop();
        lastGhostTime = timeMs;
      }
      for (let i = 0; i < boostGhosts.length; i++) {
        const ghost = boostGhosts[i];
        const sample = ghostTrail[i];
        if (!ghost) continue;
        if (sample) {
          const gSpec = atlas.courier[sample.pose];
          const gx = Math.round(originX + sample.x * scale - (i + 1) * 4 * scale);
          const gy = Math.round(groundY + sample.y * scale);
          ghost.setTexture(gSpec.key);
          ghost.setPosition(gx, gy);
          ghost.setDisplaySize(sprW, sprH);
          ghost.setTint(0xffe47a);
          ghost.setAlpha(0.32 - i * 0.09);
          ghost.setVisible(true);
        } else {
          ghost.setVisible(false);
        }
      }
    } else {
      ghostTrail.length = 0;
      lastGhostTime = -1;
      for (const ghost of boostGhosts) {
        ghost.setVisible(false);
      }
    }

    // Dynamic fluttering red scarf + boost streaks
    courierFxGfx.clear();
    const spriteLeft = px - sprW * 0.5;
    const spriteTop = py - sprH;
    const neckX = spriteLeft + spec.scarfAnchorX * scale;
    const neckY = spriteTop + spec.scarfAnchorY * scale;

    const isMoving = frame.phase === 'playing' || !grounded || boosted;
    const segments = boosted ? 9 : 7;
    const segLen = (boosted ? 3.2 : 2.7) * scale;
    const waveSpeed = boosted ? 16 : isMoving ? 11.5 : 5.2;
    const amp = (boosted ? 3.5 : isMoving ? 2.7 : 2.0) * scale;
    const verticalDrag = grounded ? -0.4 * scale : clamp(-vy * 0.018, -5.5, 5.5) * scale;
    const blockSize = Math.max(3, Math.round(3.0 * scale));

    for (let s = 0; s < segments; s++) {
      const frac = (s + 1) / segments;
      const sx = neckX - (s + 0.5) * segLen;
      const wave = Math.sin(tSec * waveSpeed - s * 0.72) * amp * (0.45 + frac * 0.7);
      const sy = neckY + wave + verticalDrag * frac;
      const segThickness = s < segments - 2 ? blockSize : Math.max(2, Math.round(blockSize * 0.75));

      // Ink border + vibrant crimson scarf
      courierFxGfx.fillStyle(0x070a14, 1);
      courierFxGfx.fillRect(
        Math.round(sx - 1),
        Math.round(sy - 1),
        segThickness + 2,
        segThickness + 2
      );
      courierFxGfx.fillStyle(s % 2 === 0 ? 0xeb2d3e : 0xff757d, 1);
      courierFxGfx.fillRect(Math.round(sx), Math.round(sy), segThickness, segThickness);
    }

    // Boost wind speed sparks
    if (boosted) {
      for (let k = 0; k < 4; k++) {
        const sparkPhase = (tSec * 6 + k * 0.25) % 1;
        const kx = px - (12 + sparkPhase * 28) * scale;
        const ky = py - (10 + k * 9) * scale;
        const len = Math.max(3, Math.round((8 - sparkPhase * 5) * scale));
        courierFxGfx.fillStyle(k % 2 === 0 ? 0xfff16b : 0xffe47a, (1 - sparkPhase) * 0.85);
        courierFxGfx.fillRect(Math.round(kx), Math.round(ky), len, Math.max(1, Math.round(1.5 * scale)));
      }
    }

    // Carried parcel tucked on courier + subtle golden glow
    if (carrying && carriedImg) {
      const cx = Math.round(spriteLeft + spec.parcelAnchorX * scale);
      const cy = Math.round(spriteTop + spec.parcelAnchorY * scale);
      const glowPulse = 0.22 + 0.12 * Math.sin(tSec * 6.5);
      courierFxGfx.fillStyle(0xffe47a, glowPulse);
      courierFxGfx.fillCircle(cx, cy, Math.max(4, 9 * scale));

      carriedImg.setVisible(true);
      carriedImg.setPosition(cx, cy);
      carriedImg.setDisplaySize(Math.round(14 * scale), Math.round(12 * scale));
    } else if (carriedImg) {
      carriedImg.setVisible(false);
    }

    lastPlayerX = frame.playerX;
  }

  return {
    draw(frame: ArtFrame): void {
      if (disposed) return;
      if (frame.width <= 0 || frame.height <= 0 || frame.scale <= 0) return;

      backdrop.update(
        frame.width,
        frame.height,
        frame.scale,
        frame.originX,
        frame.groundY,
        frame.timeMs
      );
      drawRoofsAndProps(frame);
      drawStationAndSteam(frame);
      drawPickups(frame);
      drawCourier(frame);
    },

    dispose(): void {
      if (disposed) return;
      disposed = true;

      backdrop.dispose();
      for (const ts of roofFacades) ts.destroy();
      for (const ts of roofTrims) ts.destroy();
      for (const img of propImgs) img.destroy();
      for (const img of pickupGlowImgs) img.destroy();
      for (const img of pickupImgs) img.destroy();
      for (const ghost of boostGhosts) ghost.destroy();

      roofFacades.length = 0;
      roofFacadeKeys.length = 0;
      roofTrims.length = 0;
      roofTrimKeys.length = 0;
      propImgs.length = 0;
      pickupGlowImgs.length = 0;
      pickupImgs.length = 0;
      boostGhosts.length = 0;

      roofEdgeGfx.destroy();
      stationImg?.destroy();
      steamDeviceImg?.destroy();
      steamPlumeImg?.destroy();
      overlayGfx.destroy();
      playerImg.destroy();
      carriedImg?.destroy();
      courierFxGfx.destroy();

      reg.disposeAll();
    },
  };
}

// Re-export palette constant for tests or debugging inspection if needed
export { PALETTE };
