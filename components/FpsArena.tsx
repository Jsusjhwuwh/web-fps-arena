'use client';

import React, { useEffect, useRef, useState, useCallback } from 'react';
import * as THREE from 'three';
import {
  GAME_CONFIG,
  MAP_WALLS,
  ITEM_PADS,
  SPAWN_POINTS,
  ItemType,
} from '@/lib/gameConfig';
import { createArenaTextures } from '@/lib/textures';
import {
  PlayerState,
  KillEvent,
  RemoteMovement,
  GameMode,
  AiDifficulty,
} from '@/hooks/useMultiplayer';
import {
  Crosshair,
  Heart,
  Shield,
  Zap,
  RotateCw,
  LogOut,
  Monitor,
  Smartphone,
  Sparkles,
  Skull,
  RotateCcw,
} from 'lucide-react';

interface FpsArenaProps {
  roomCode: string;
  gameMode: GameMode;
  aiDifficulty: AiDifficulty;
  localPlayer: { id: string; name: string };
  players: Record<string, PlayerState>;
  remoteMovementsRef: React.MutableRefObject<Record<string, RemoteMovement>>;
  killFeed: KillEvent[];
  incomingDamageTick: number;
  onBroadcastMove: (data: {
    x: number;
    y: number;
    z: number;
    yaw: number;
    vx: number;
    vz: number;
  }) => void;
  onBroadcastHit: (targetId: string, damage: number, isHeadshot: boolean) => void;
  onApplyAiDamageToLocal: (botName: string, damage: number, isHeadshot: boolean) => void;
  onSyncLocalVitals: (hp: number, shield: number) => void;
  onMatchTimeout: () => void;
  onLeaveRoom: () => void;
}

function damp(current: number, target: number, lambda: number, dt: number) {
  return THREE.MathUtils.lerp(current, target, 1 - Math.exp(-lambda * dt));
}

function dampAngle(current: number, target: number, lambda: number, dt: number) {
  let diff = target - current;
  while (diff > Math.PI) diff -= Math.PI * 2;
  while (diff < -Math.PI) diff += Math.PI * 2;
  return current + diff * (1 - Math.exp(-lambda * dt));
}

function createNameTagSprite(name: string, hpRatio = 1) {
  const canvas = document.createElement('canvas');
  canvas.width = 320;
  canvas.height = 72;
  const ctx = canvas.getContext('2d')!;

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  const material = new THREE.SpriteMaterial({
    map: texture,
    transparent: true,
    depthTest: true,
    depthWrite: false,
  });
  const sprite = new THREE.Sprite(material);
  sprite.scale.set(1.35, 0.3, 1);

  const redraw = (nextName: string, nextHpRatio: number) => {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.font = 'bold 24px sans-serif';
    const textWidth = Math.min(260, ctx.measureText(nextName).width);
    const pillW = Math.max(120, textWidth + 32);
    const pillH = 48;
    const x = (canvas.width - pillW) / 2;
    const y = (canvas.height - pillH) / 2;

    ctx.fillStyle = 'rgba(15, 23, 42, 0.72)';
    ctx.beginPath();
    ctx.roundRect(x, y, pillW, pillH, 12);
    ctx.fill();

    ctx.strokeStyle = 'rgba(250, 204, 21, 0.55)';
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.fillStyle = '#f8fafc';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(nextName, canvas.width / 2, y + 18, 250);

    const barW = pillW - 24;
    const barH = 6;
    const barX = x + 12;
    const barY = y + 34;

    ctx.fillStyle = 'rgba(30, 41, 59, 0.9)';
    ctx.beginPath();
    ctx.roundRect(barX, barY, barW, barH, 3);
    ctx.fill();

    const clamped = Math.max(0, Math.min(1, nextHpRatio));
    ctx.fillStyle = clamped > 0.35 ? '#22c55e' : '#ef4444';
    ctx.beginPath();
    ctx.roundRect(barX, barY, barW * clamped, barH, 3);
    ctx.fill();

    texture.needsUpdate = true;
  };

  redraw(name, hpRatio);
  return { sprite, texture, material, redraw };
}

export default function FpsArena({
  roomCode,
  gameMode,
  aiDifficulty,
  localPlayer,
  players,
  remoteMovementsRef,
  killFeed,
  incomingDamageTick,
  onBroadcastMove,
  onBroadcastHit,
  onApplyAiDamageToLocal,
  onSyncLocalVitals,
  onMatchTimeout,
  onLeaveRoom,
}: FpsArenaProps) {
  const mountRef = useRef<HTMLDivElement>(null);

  const [isMobile, setIsMobile] = useState(false);
  const [isPortraitViewport, setIsPortraitViewport] = useState(false);
  const [forceCssLandscape, setForceCssLandscape] = useState(false);
  const [highQuality, setHighQuality] = useState(true);
  const [isLocked, setIsLocked] = useState(false);

  const [fps, setFps] = useState(60);
  const [ammo, setAmmo] = useState(GAME_CONFIG.WEAPON.MAG_SIZE);
  const [isReloading, setIsReloading] = useState(false);
  const [speedBoostTimer, setSpeedBoostTimer] = useState(0);
  // Vòng tâm vàng khi tâm dính người chơi/địch; tâm đỏ khi bắn trúng địch
  const [aimOnEnemyYellow, setAimOnEnemyYellow] = useState(false);
  const [hitMarkerRed, setHitMarkerRed] = useState<'none' | 'body' | 'head'>('none');
  const [damageFlash, setDamageFlash] = useState(false);
  const [timeLeft, setTimeLeft] = useState(GAME_CONFIG.MATCH_DURATION);

  const selfPlayer = players[localPlayer.id];
  const hp = selfPlayer?.hp ?? GAME_CONFIG.MAX_HP;
  const shield = selfPlayer?.shield ?? 0;
  const isDead = selfPlayer?.isDead ?? false;
  const kills = selfPlayer?.kills ?? 0;

  const stateRef = useRef({
    pos: new THREE.Vector3(SPAWN_POINTS[0].x, GAME_CONFIG.PLAYER_HEIGHT, SPAWN_POINTS[0].z),
    vel: new THREE.Vector3(0, 0, 0),
    yaw: 0,
    pitch: 0,
    onGround: true,
    ammo: GAME_CONFIG.WEAPON.MAG_SIZE,
    isReloading: false,
    reloadTimer: 0,
    fireCooldown: 0,
    isFiring: false,
    recoilOffset: 0,
    swayX: 0,
    swayY: 0,
    bobTimer: 0,
    speedBoost: 0,
    keys: {} as Record<string, boolean>,
    joyMove: { x: 0, y: 0 },
  });

  const playersRef = useRef(players);
  useEffect(() => {
    playersRef.current = players;
  }, [players]);

  const toggleLandscapeRotation = useCallback(async () => {
    if (forceCssLandscape) {
      setForceCssLandscape(false);
      return;
    }
    try {
      if (!document.fullscreenElement && document.documentElement.requestFullscreen) {
        await document.documentElement.requestFullscreen();
      }
      const orientation = screen.orientation as ScreenOrientation & {
        lock?: (mode: string) => Promise<void>;
      };
      if (orientation?.lock) {
        await orientation.lock('landscape');
      }
    } catch {
      // Bỏ qua nếu OS khóa xoay
    }
    setTimeout(() => {
      if (window.innerHeight > window.innerWidth) {
        setForceCssLandscape(true);
      }
    }, 120);
  }, [forceCssLandscape]);

  useEffect(() => {
    const touchDevice = 'ontouchstart' in window || navigator.maxTouchPoints > 0;
    setIsMobile(touchDevice);
    if (touchDevice) {
      setHighQuality(false);
      if (window.innerHeight > window.innerWidth) {
        setForceCssLandscape(true);
      }
    }

    const checkViewport = () => {
      const portrait = window.innerHeight > window.innerWidth;
      setIsPortraitViewport(portrait);
      if (!portrait) {
        setForceCssLandscape(false);
      }
    };
    checkViewport();
    window.addEventListener('resize', checkViewport);
    return () => {
      window.removeEventListener('resize', checkViewport);
      if (touchDevice && document.fullscreenElement) {
        document.exitFullscreen?.().catch(() => {});
      }
    };
  }, []);

  const isCssRotated = isMobile && forceCssLandscape && isPortraitViewport;
  const isCssRotatedRef = useRef(isCssRotated);
  useEffect(() => {
    isCssRotatedRef.current = isCssRotated;
  }, [isCssRotated]);

  useEffect(() => {
    if (incomingDamageTick === 0) return;
    setDamageFlash(true);
    const t = setTimeout(() => setDamageFlash(false), 180);
    return () => clearTimeout(t);
  }, [incomingDamageTick]);

  const prevDeadRef = useRef(false);
  useEffect(() => {
    if (prevDeadRef.current && !isDead) {
      let bestSpawn = SPAWN_POINTS[0];
      let maxDist = -1;
      for (const sp of SPAWN_POINTS) {
        let minEnemyDist = Infinity;
        Object.values(playersRef.current).forEach((p) => {
          if (p.id !== localPlayer.id && !p.isDead) {
            const d = (p.x - sp.x) ** 2 + (p.z - sp.z) ** 2;
            if (d < minEnemyDist) minEnemyDist = d;
          }
        });
        if (minEnemyDist > maxDist) {
          maxDist = minEnemyDist;
          bestSpawn = sp;
        }
      }
      stateRef.current.pos.set(bestSpawn.x, GAME_CONFIG.PLAYER_HEIGHT, bestSpawn.z);
      stateRef.current.ammo = GAME_CONFIG.WEAPON.MAG_SIZE;
      setAmmo(GAME_CONFIG.WEAPON.MAG_SIZE);
    }
    prevDeadRef.current = isDead;
  }, [isDead, localPlayer.id]);

  useEffect(() => {
    const timer = setInterval(() => {
      setTimeLeft((prev) => {
        if (prev <= 1) {
          clearInterval(timer);
          onMatchTimeout();
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(timer);
  }, [onMatchTimeout]);

  const triggerReload = useCallback(() => {
    const s = stateRef.current;
    if (s.isReloading || s.ammo === GAME_CONFIG.WEAPON.MAG_SIZE) return;
    s.isReloading = true;
    s.reloadTimer = GAME_CONFIG.WEAPON.RELOAD_TIME;
    setIsReloading(true);
  }, []);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const getRenderSize = () => {
      if (isCssRotatedRef.current) {
        return { w: window.innerHeight, h: window.innerWidth };
      }
      return {
        w: container.clientWidth || window.innerWidth,
        h: container.clientHeight || window.innerHeight,
      };
    };

    const initSize = getRenderSize();
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x38bdf8);
    scene.fog = new THREE.FogExp2(0x7dd3fc, 0.0085);

    const camera = new THREE.PerspectiveCamera(75, initSize.w / initSize.h, 0.1, 140);
    camera.rotation.order = 'YXZ';

    const renderer = new THREE.WebGLRenderer({
      antialias: highQuality && !isMobile,
      powerPreference: 'high-performance',
      stencil: false,
    });
    const maxDpr = highQuality ? (isMobile ? 1.5 : 2) : isMobile ? 1.2 : 1.4;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, maxDpr));
    renderer.setSize(initSize.w, initSize.h);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.22;
    renderer.shadowMap.enabled = false;
    container.appendChild(renderer.domElement);

    // Bầu trời chuyển sắc ban ngày tươi sáng + Mặt trời + Mây bay
    const skyCanvas = document.createElement('canvas');
    skyCanvas.width = 512;
    skyCanvas.height = 256;
    const skyCtx = skyCanvas.getContext('2d')!;
    const skyGrad = skyCtx.createLinearGradient(0, 0, 0, 256);
    skyGrad.addColorStop(0, '#0284c7');
    skyGrad.addColorStop(0.52, '#38bdf8');
    skyGrad.addColorStop(0.85, '#bae6fd');
    skyGrad.addColorStop(1, '#e0f2fe');
    skyCtx.fillStyle = skyGrad;
    skyCtx.fillRect(0, 0, 512, 256);

    // Đám mây mềm trên bầu trời
    skyCtx.fillStyle = 'rgba(255, 255, 255, 0.45)';
    for (let i = 0; i < 14; i++) {
      const cx = (i * 41) % 512;
      const cy = 45 + ((i * 29) % 90);
      skyCtx.beginPath();
      skyCtx.ellipse(cx, cy, 34, 10, 0, 0, Math.PI * 2);
      skyCtx.fill();
    }

    const skyTex = new THREE.CanvasTexture(skyCanvas);
    skyTex.colorSpace = THREE.SRGBColorSpace;
    const skyDome = new THREE.Mesh(
      new THREE.SphereGeometry(115, 24, 16),
      new THREE.MeshBasicMaterial({ map: skyTex, side: THREE.BackSide, depthWrite: false })
    );
    scene.add(skyDome);

    const sunDisc = new THREE.Mesh(
      new THREE.CircleGeometry(6.5, 24),
      new THREE.MeshBasicMaterial({ color: 0xfef9c3, fog: false })
    );
    sunDisc.position.set(48, 56, -65);
    sunDisc.lookAt(0, 0, 0);
    scene.add(sunDisc);

    // Ánh sáng sáng rõ, thoáng đãng cho toàn map
    const hemiLight = new THREE.HemisphereLight(0xf0f9ff, 0x334155, 1.55);
    scene.add(hemiLight);

    const dirLight = new THREE.DirectionalLight(0xfffbeb, 1.35);
    dirLight.position.set(22, 34, 16);
    scene.add(dirLight);

    const fillLight = new THREE.DirectionalLight(0x7dd3fc, 0.65);
    fillLight.position.set(-20, 18, -18);
    scene.add(fillLight);

    const { floorTex, wallTex, crateTex } = createArenaTextures();

    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(GAME_CONFIG.MAP_SIZE, GAME_CONFIG.MAP_SIZE),
      new THREE.MeshLambertMaterial({ map: floorTex, color: 0xdbeafe })
    );
    floor.rotation.x = -Math.PI / 2;
    scene.add(floor);

    // Vùng sân ngoại vi rộng bao quanh map giúp không gian có chiều sâu
    const outerGround = new THREE.Mesh(
      new THREE.PlaneGeometry(240, 240),
      new THREE.MeshLambertMaterial({ color: 0x1e293b })
    );
    outerGround.rotation.x = -Math.PI / 2;
    outerGround.position.y = -0.05;
    scene.add(outerGround);

    const wallMeshes: THREE.Mesh[] = [];
    const wallMat = new THREE.MeshLambertMaterial({ map: wallTex, color: 0xe2e8f0 });
    const crateMat = new THREE.MeshLambertMaterial({ map: crateTex, color: 0xf8fafc });
    const pillarMat = new THREE.MeshLambertMaterial({ map: wallTex, color: 0xcbd5e1 });

    MAP_WALLS.forEach((w) => {
      const geo = new THREE.BoxGeometry(w.w, w.h, w.d);
      const mat = w.kind === 'crate' ? crateMat : w.kind === 'pillar' ? pillarMat : wallMat;
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.set(w.x, w.y, w.z);
      scene.add(mesh);
      wallMeshes.push(mesh);
    });

    // Chi tiết trang trí đấu trường: cột đèn năng lượng 4 góc + bục chiến thuật trung tâm
    const poleMat = new THREE.MeshLambertMaterial({ color: 0x475569 });
    const lampBulbMat = new THREE.MeshBasicMaterial({ color: 0xfef08a });
    const beaconMat = new THREE.MeshBasicMaterial({ color: 0x38bdf8 });

    const cornerCoords = [
      [-17, -17],
      [17, -17],
      [-17, 17],
      [17, 17],
    ];
    cornerCoords.forEach(([cx, cz]) => {
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.22, 5.2, 8), poleMat);
      pole.position.set(cx, 2.6, cz);
      const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.22, 0.55), lampBulbMat);
      lamp.position.set(cx, 5.25, cz);
      scene.add(pole, lamp);
    });

    const centerRing = new THREE.Mesh(new THREE.RingGeometry(2.1, 2.35, 24), beaconMat);
    centerRing.rotation.x = -Math.PI / 2;
    centerRing.position.set(0, 0.03, 0);
    scene.add(centerRing);

    // Mô hình súng trường góc nhìn thứ nhất gọn nhẹ
    const weaponGroup = new THREE.Group();
    const gunDarkMat = new THREE.MeshLambertMaterial({ color: 0x0f172a });
    const gunBodyMat = new THREE.MeshLambertMaterial({ color: 0x1e293b });
    const gunAccentMat = new THREE.MeshBasicMaterial({ color: 0x38bdf8 });

    const receiver = new THREE.Mesh(new THREE.BoxGeometry(0.064, 0.082, 0.38), gunBodyMat);
    const handguard = new THREE.Mesh(new THREE.BoxGeometry(0.056, 0.068, 0.22), gunDarkMat);
    handguard.position.set(0, 0.004, -0.25);

    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.014, 0.16, 8), gunDarkMat);
    barrel.rotation.x = Math.PI / 2;
    barrel.position.set(0, 0.008, -0.41);

    const magazine = new THREE.Mesh(new THREE.BoxGeometry(0.044, 0.12, 0.07), gunDarkMat);
    magazine.position.set(0, -0.085, -0.06);
    magazine.rotation.x = -0.18;

    const holoFrame = new THREE.Mesh(new THREE.BoxGeometry(0.048, 0.042, 0.075), gunDarkMat);
    holoFrame.position.set(0, 0.062, 0.02);
    const holoGlow = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.024, 0.01), gunAccentMat);
    holoGlow.position.set(0, 0.064, 0.02);

    const sideStrip = new THREE.Mesh(new THREE.BoxGeometry(0.068, 0.012, 0.3), gunAccentMat);
    sideStrip.position.set(0, 0.018, -0.02);

    const muzzleFlash = new THREE.Group();
    const flashCore = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.055, 0),
      new THREE.MeshBasicMaterial({ color: 0xfef08a })
    );
    const flashStar = new THREE.Mesh(
      new THREE.RingGeometry(0.025, 0.1, 6),
      new THREE.MeshBasicMaterial({ color: 0xf97316, side: THREE.DoubleSide })
    );
    muzzleFlash.add(flashCore, flashStar);
    muzzleFlash.position.set(0, 0.008, -0.5);
    muzzleFlash.visible = false;

    weaponGroup.add(
      receiver,
      handguard,
      barrel,
      magazine,
      holoFrame,
      holoGlow,
      sideStrip,
      muzzleFlash
    );
    weaponGroup.scale.set(0.62, 0.62, 0.62);
    weaponGroup.position.set(0.26, -0.23, -0.32);
    camera.add(weaponGroup);
    scene.add(camera);

    // Đạn 3D & tia lửa va chạm
    const bulletPool: {
      mesh: THREE.Group;
      start: THREE.Vector3;
      end: THREE.Vector3;
      progress: number;
      duration: number;
      active: boolean;
    }[] = [];

    const bulletCoreGeo = new THREE.CylinderGeometry(0.012, 0.012, 0.9, 6);
    bulletCoreGeo.rotateX(Math.PI / 2);
    const bulletGlowGeo = new THREE.CylinderGeometry(0.03, 0.03, 1.15, 6);
    bulletGlowGeo.rotateX(Math.PI / 2);

    const bulletCoreMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    const bulletGlowMat = new THREE.MeshBasicMaterial({
      color: 0xfacc15,
      transparent: true,
      opacity: 0.75,
    });

    for (let i = 0; i < 24; i++) {
      const bolt = new THREE.Group();
      bolt.add(
        new THREE.Mesh(bulletCoreGeo, bulletCoreMat),
        new THREE.Mesh(bulletGlowGeo, bulletGlowMat)
      );
      bolt.visible = false;
      scene.add(bolt);
      bulletPool.push({
        mesh: bolt,
        start: new THREE.Vector3(),
        end: new THREE.Vector3(),
        progress: 0,
        duration: 0.08,
        active: false,
      });
    }
    let bulletIdx = 0;

    const spawnBulletBolt = (start: THREE.Vector3, end: THREE.Vector3) => {
      const b = bulletPool[bulletIdx];
      bulletIdx = (bulletIdx + 1) % bulletPool.length;
      b.start.copy(start);
      b.end.copy(end);
      const dist = Math.max(0.5, start.distanceTo(end));
      b.duration = Math.min(0.13, Math.max(0.03, dist / 155));
      b.progress = 0;
      b.active = true;
      b.mesh.position.copy(start);
      b.mesh.lookAt(end);
      b.mesh.visible = true;
    };

    const sparkPool: {
      mesh: THREE.Mesh;
      vel: THREE.Vector3;
      life: number;
    }[] = [];
    const sparkGeo = new THREE.BoxGeometry(0.045, 0.045, 0.045);
    const wallSparkMat = new THREE.MeshBasicMaterial({ color: 0xfbbf24 });
    const hitSparkMat = new THREE.MeshBasicMaterial({ color: 0xef4444 });

    for (let i = 0; i < 24; i++) {
      const m = new THREE.Mesh(sparkGeo, wallSparkMat);
      m.visible = false;
      scene.add(m);
      sparkPool.push({ mesh: m, vel: new THREE.Vector3(), life: 0 });
    }
    let sparkIdx = 0;

    const spawnImpactSparks = (point: THREE.Vector3, isEnemy: boolean) => {
      const count = isEnemy ? 6 : 4;
      for (let i = 0; i < count; i++) {
        const sp = sparkPool[sparkIdx];
        sparkIdx = (sparkIdx + 1) % sparkPool.length;
        sp.mesh.material = isEnemy ? hitSparkMat : wallSparkMat;
        sp.mesh.position.copy(point);
        sp.vel.set(
          (Math.random() - 0.5) * 5.8,
          Math.random() * 3.6 + 1.2,
          (Math.random() - 0.5) * 5.8
        );
        sp.life = 0.22;
        sp.mesh.visible = true;
      }
    };

    // Vật phẩm trên bản đồ
    const itemTypes: ItemType[] = ['heal', 'shield', 'speed'];
    const itemColors: Record<ItemType, number> = {
      heal: 0x22c55e,
      shield: 0x38bdf8,
      speed: 0xfacc15,
    };

    const activeItems = ITEM_PADS.map((pad, idx) => {
      const padBase = new THREE.Mesh(
        new THREE.CylinderGeometry(0.7, 0.85, 0.1, 14),
        new THREE.MeshBasicMaterial({ color: 0x475569 })
      );
      padBase.position.set(pad.x, 0.05, pad.z);
      scene.add(padBase);

      const initialType = itemTypes[idx % itemTypes.length];
      const orb = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.35, 0),
        new THREE.MeshBasicMaterial({ color: itemColors[initialType] })
      );
      orb.position.set(pad.x, 0.85, pad.z);
      scene.add(orb);

      return {
        pad,
        mesh: orb,
        type: initialType,
        active: true,
        respawnTimer: 0,
      };
    });

    // Mô hình nhân vật chiến binh + Tên & Thanh máu trên đầu
    interface EnemyVisual {
      group: THREE.Group;
      hipGroup: THREE.Group;
      torsoGroup: THREE.Group;
      headGroup: THREE.Group;
      bodyHitbox: THREE.Mesh;
      headHitbox: THREE.Mesh;
      leftLegPivot: THREE.Group;
      rightLegPivot: THREE.Group;
      armorMat: THREE.MeshLambertMaterial;
      nameSprite: THREE.Sprite;
      nameTex: THREE.CanvasTexture;
      nameMat: THREE.SpriteMaterial;
      redrawNameTag: (name: string, hpRatio: number) => void;
      renderedName: string;
      renderedHp: number;
      walkPhase: number;
      hitFlash: number;
      aiWaypoint: THREE.Vector3;
      aiStrafeDir: number;
      aiFireTimer: number;
    }
    const enemyMeshes = new Map<string, EnemyVisual>();

    const darkGearMat = new THREE.MeshLambertMaterial({ color: 0x0f172a });
    const slateGearMat = new THREE.MeshLambertMaterial({ color: 0x334155 });
    const helmetMat = new THREE.MeshLambertMaterial({ color: 0x1e293b });
    const visorGlowMat = new THREE.MeshBasicMaterial({ color: 0xf43f5e });
    const coreGlowMat = new THREE.MeshBasicMaterial({ color: 0x38bdf8 });

    const chestGeo = new THREE.BoxGeometry(0.46, 0.56, 0.26);
    const vestGeo = new THREE.BoxGeometry(0.4, 0.38, 0.3);
    const shoulderGeo = new THREE.BoxGeometry(0.18, 0.2, 0.24);
    const backpackGeo = new THREE.BoxGeometry(0.32, 0.42, 0.16);
    const headGeo = new THREE.BoxGeometry(0.32, 0.32, 0.34);
    const helmetCapGeo = new THREE.BoxGeometry(0.35, 0.14, 0.37);
    const visorGeo = new THREE.BoxGeometry(0.28, 0.09, 0.05);
    const upperArmGeo = new THREE.BoxGeometry(0.13, 0.36, 0.13);
    const legGeo = new THREE.BoxGeometry(0.16, 0.42, 0.18);
    const bootGeo = new THREE.BoxGeometry(0.17, 0.28, 0.23);

    const getOrCreateEnemy = (id: string, playerName: string, currentHp: number): EnemyVisual => {
      let existing = enemyMeshes.get(id);
      if (!existing) {
        const group = new THREE.Group();
        const armorMat = new THREE.MeshLambertMaterial({ color: 0xe11d48 });

        const hipGroup = new THREE.Group();
        hipGroup.position.y = 0.72;

        const torsoGroup = new THREE.Group();

        const bodyHitbox = new THREE.Mesh(chestGeo, armorMat);
        bodyHitbox.position.y = 0.28;
        bodyHitbox.userData = { playerId: id, isHead: false };

        const vest = new THREE.Mesh(vestGeo, darkGearMat);
        vest.position.y = 0.31;
        vest.userData = { playerId: id, isHead: false };

        const leftShoulder = new THREE.Mesh(shoulderGeo, armorMat);
        leftShoulder.position.set(-0.31, 0.46, 0);
        const rightShoulder = new THREE.Mesh(shoulderGeo, armorMat);
        rightShoulder.position.set(0.31, 0.46, 0);

        const backpack = new THREE.Mesh(backpackGeo, slateGearMat);
        backpack.position.set(0, 0.32, 0.19);
        const backCore = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.22, 0.03), coreGlowMat);
        backCore.position.set(0, 0.32, 0.28);

        const headGroup = new THREE.Group();
        headGroup.position.y = 0.62;

        const headHitbox = new THREE.Mesh(headGeo, helmetMat);
        headHitbox.position.y = 0.16;
        headHitbox.userData = { playerId: id, isHead: true };

        const helmetCap = new THREE.Mesh(helmetCapGeo, armorMat);
        helmetCap.position.y = 0.28;
        helmetCap.userData = { playerId: id, isHead: true };

        const visor = new THREE.Mesh(visorGeo, visorGlowMat);
        visor.position.set(0, 0.17, -0.16);
        visor.userData = { playerId: id, isHead: true };

        headGroup.add(headHitbox, helmetCap, visor);

        const leftArm = new THREE.Mesh(upperArmGeo, slateGearMat);
        leftArm.position.set(-0.3, 0.3, -0.12);
        leftArm.rotation.x = 0.85;
        leftArm.rotation.z = -0.15;

        const rightArm = new THREE.Mesh(upperArmGeo, slateGearMat);
        rightArm.position.set(0.3, 0.3, -0.12);
        rightArm.rotation.x = 0.95;
        rightArm.rotation.z = 0.15;

        const rifleBody = new THREE.Mesh(new THREE.BoxGeometry(0.065, 0.085, 0.54), darkGearMat);
        rifleBody.position.set(0.14, 0.24, -0.36);
        const rifleBarrel = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.03, 0.22), slateGearMat);
        rifleBarrel.position.set(0.14, 0.25, -0.68);

        torsoGroup.add(
          bodyHitbox,
          vest,
          leftShoulder,
          rightShoulder,
          backpack,
          backCore,
          headGroup,
          leftArm,
          rightArm,
          rifleBody,
          rifleBarrel
        );

        const leftLegPivot = new THREE.Group();
        leftLegPivot.position.set(-0.13, 0, 0);
        const lThigh = new THREE.Mesh(legGeo, slateGearMat);
        lThigh.position.y = -0.21;
        lThigh.userData = { playerId: id, isHead: false };
        const lBoot = new THREE.Mesh(bootGeo, darkGearMat);
        lBoot.position.set(0, -0.56, -0.02);
        lBoot.userData = { playerId: id, isHead: false };
        leftLegPivot.add(lThigh, lBoot);

        const rightLegPivot = new THREE.Group();
        rightLegPivot.position.set(0.13, 0, 0);
        const rThigh = new THREE.Mesh(legGeo, slateGearMat);
        rThigh.position.y = -0.21;
        rThigh.userData = { playerId: id, isHead: false };
        const rBoot = new THREE.Mesh(bootGeo, darkGearMat);
        rBoot.position.set(0, -0.56, -0.02);
        rBoot.userData = { playerId: id, isHead: false };
        rightLegPivot.add(rThigh, rBoot);

        hipGroup.add(torsoGroup, leftLegPivot, rightLegPivot);

        const shadowDisc = new THREE.Mesh(
          new THREE.CircleGeometry(0.45, 14),
          new THREE.MeshBasicMaterial({ color: 0x020617, transparent: true, opacity: 0.42 })
        );
        shadowDisc.rotation.x = -Math.PI / 2;
        shadowDisc.position.y = 0.02;

        const tag = createNameTagSprite(playerName || 'Địch', currentHp / GAME_CONFIG.MAX_HP);
        tag.sprite.position.set(0, 2.1, 0);

        group.add(hipGroup, shadowDisc, tag.sprite);
        scene.add(group);

        existing = {
          group,
          hipGroup,
          torsoGroup,
          headGroup,
          bodyHitbox,
          headHitbox,
          leftLegPivot,
          rightLegPivot,
          armorMat,
          nameSprite: tag.sprite,
          nameTex: tag.texture,
          nameMat: tag.material,
          redrawNameTag: tag.redraw,
          renderedName: playerName,
          renderedHp: currentHp,
          walkPhase: 0,
          hitFlash: 0,
          aiWaypoint: new THREE.Vector3(
            (Math.random() - 0.5) * 24,
            0,
            (Math.random() - 0.5) * 24
          ),
          aiStrafeDir: Math.random() > 0.5 ? 1 : -1,
          aiFireTimer: 1.1,
        };
        enemyMeshes.set(id, existing);
      } else if (
        (playerName && existing.renderedName !== playerName) ||
        existing.renderedHp !== currentHp
      ) {
        if (currentHp < existing.renderedHp) {
          existing.hitFlash = 0.14;
        }
        existing.renderedName = playerName || existing.renderedName;
        existing.renderedHp = currentHp;
        existing.redrawNameTag(existing.renderedName, currentHp / GAME_CONFIG.MAX_HP);
      }
      return existing;
    };

    const raycaster = new THREE.Raycaster();
    let lastYellowState = false;
    let redTimeoutId: ReturnType<typeof setTimeout> | null = null;

    const triggerRedHitMarker = (isHead: boolean) => {
      setHitMarkerRed(isHead ? 'head' : 'body');
      if (redTimeoutId) clearTimeout(redTimeoutId);
      redTimeoutId = setTimeout(() => setHitMarkerRed('none'), 140);
    };

    const fireWeapon = () => {
      const s = stateRef.current;
      const me = playersRef.current[localPlayer.id];
      if (me?.isDead || s.isReloading || s.fireCooldown > 0) return;
      if (s.ammo <= 0) {
        triggerReload();
        return;
      }

      s.ammo -= 1;
      s.fireCooldown = GAME_CONFIG.WEAPON.FIRE_RATE;
      s.recoilOffset = 0.052;
      muzzleFlash.visible = true;
      muzzleFlash.rotation.z = Math.random() * Math.PI * 2;
      setAmmo(s.ammo);

      raycaster.setFromCamera(new THREE.Vector2(0, 0), camera);
      raycaster.far = GAME_CONFIG.WEAPON.RANGE;

      const enemyHitboxes: THREE.Object3D[] = [];
      enemyMeshes.forEach((e) => {
        if (e.group.visible) {
          enemyHitboxes.push(e.bodyHitbox, e.headHitbox);
        }
      });

      const wallHits = raycaster.intersectObjects(wallMeshes, false);
      const enemyHits = raycaster.intersectObjects(enemyHitboxes, false);

      const wallDist = wallHits.length > 0 ? wallHits[0].distance : Infinity;
      const enemyHit = enemyHits.length > 0 ? enemyHits[0] : null;

      const muzzleWorldPos = new THREE.Vector3();
      muzzleFlash.getWorldPosition(muzzleWorldPos);

      if (enemyHit && enemyHit.distance < wallDist) {
        spawnBulletBolt(muzzleWorldPos, enemyHit.point);
        spawnImpactSparks(enemyHit.point, true);
        const targetId = enemyHit.object.userData.playerId as string;
        const isHead = Boolean(enemyHit.object.userData.isHead);
        const dmg = Math.round(
          GAME_CONFIG.WEAPON.DAMAGE *
            (isHead ? GAME_CONFIG.WEAPON.HEADSHOT_MULTIPLIER : 1)
        );
        onBroadcastHit(targetId, dmg, isHead);

        const targetVisual = enemyMeshes.get(targetId);
        if (targetVisual) targetVisual.hitFlash = 0.14;

        triggerRedHitMarker(isHead);
      } else if (wallHits.length > 0) {
        spawnBulletBolt(muzzleWorldPos, wallHits[0].point);
        spawnImpactSparks(wallHits[0].point, false);
      } else {
        const farPoint = raycaster.ray.origin
          .clone()
          .add(raycaster.ray.direction.clone().multiplyScalar(45));
        spawnBulletBolt(muzzleWorldPos, farPoint);
      }

      if (s.ammo === 0) triggerReload();
    };

    const resolveCollisions = (pos: THREE.Vector3) => {
      const r = GAME_CONFIG.PLAYER_RADIUS;
      const halfMap = GAME_CONFIG.MAP_SIZE / 2 - r;
      pos.x = THREE.MathUtils.clamp(pos.x, -halfMap, halfMap);
      pos.z = THREE.MathUtils.clamp(pos.z, -halfMap, halfMap);

      for (const w of MAP_WALLS) {
        const minX = w.x - w.w / 2 - r;
        const maxX = w.x + w.w / 2 + r;
        const minZ = w.z - w.d / 2 - r;
        const maxZ = w.z + w.d / 2 + r;

        if (pos.x > minX && pos.x < maxX && pos.z > minZ && pos.z < maxZ) {
          const overlapLeft = pos.x - minX;
          const overlapRight = maxX - pos.x;
          const overlapTop = pos.z - minZ;
          const overlapBottom = maxZ - pos.z;
          const minOverlap = Math.min(overlapLeft, overlapRight, overlapTop, overlapBottom);

          if (minOverlap === overlapLeft) pos.x = minX;
          else if (minOverlap === overlapRight) pos.x = maxX;
          else if (minOverlap === overlapTop) pos.z = minZ;
          else if (minOverlap === overlapBottom) pos.z = maxZ;
        }
      }
    };

    const onKeyDown = (e: KeyboardEvent) => {
      stateRef.current.keys[e.code] = true;
      if (e.code === 'KeyR') triggerReload();
      if (e.code === 'KeyF') stateRef.current.isFiring = true;
    };
    const onKeyUp = (e: KeyboardEvent) => {
      stateRef.current.keys[e.code] = false;
      if (e.code === 'KeyF') stateRef.current.isFiring = false;
    };
    const onMouseMove = (e: MouseEvent) => {
      if (document.pointerLockElement !== renderer.domElement) return;
      const sensitivity = lastYellowState ? 0.0017 : 0.0022;
      stateRef.current.yaw -= e.movementX * sensitivity;
      stateRef.current.pitch = THREE.MathUtils.clamp(
        stateRef.current.pitch - e.movementY * sensitivity,
        -Math.PI / 2.2,
        Math.PI / 2.2
      );
      stateRef.current.swayX = THREE.MathUtils.clamp(-e.movementX * 0.0008, -0.025, 0.025);
      stateRef.current.swayY = THREE.MathUtils.clamp(e.movementY * 0.0008, -0.025, 0.025);
    };
    const onMouseDown = (e: MouseEvent) => {
      if (e.button === 0 && document.pointerLockElement === renderer.domElement) {
        stateRef.current.isFiring = true;
      }
    };
    const onMouseUp = (e: MouseEvent) => {
      if (e.button === 0) stateRef.current.isFiring = false;
    };
    const onPointerLockChange = () => {
      setIsLocked(document.pointerLockElement === renderer.domElement);
    };
    const onResize = () => {
      const sz = getRenderSize();
      camera.aspect = sz.w / sz.h;
      camera.updateProjectionMatrix();
      renderer.setSize(sz.w, sz.h);
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mousedown', onMouseDown);
    window.addEventListener('mouseup', onMouseUp);
    document.addEventListener('pointerlockchange', onPointerLockChange);
    window.addEventListener('resize', onResize);

    let animId = 0;
    let lastTime = performance.now();
    let fpsFrames = 0;
    let fpsLastCheck = lastTime;
    let networkTickTimer = 0;
    let lastTrackedRotated = isCssRotatedRef.current;

    const projVec = new THREE.Vector3();
    const targetAimVec = new THREE.Vector3();
    const dirToEnemyVec = new THREE.Vector3();
    const moveDirVec = new THREE.Vector3();
    const aiTargetPos = new THREE.Vector3();
    const aiGunStart = new THREE.Vector3();
    const upAxis = new THREE.Vector3(0, 1, 0);

    const aiSettings =
      aiDifficulty === 'easy'
        ? { speed: 3.4, fireInterval: 1.55, damage: 7, spread: 0.24 }
        : aiDifficulty === 'medium'
        ? { speed: 4.8, fireInterval: 0.95, damage: 12, spread: 0.11 }
        : { speed: 6.2, fireInterval: 0.58, damage: 17, spread: 0.045 };

    const animate = (now: number) => {
      animId = requestAnimationFrame(animate);
      const dt = Math.min((now - lastTime) / 1000, 0.05);
      lastTime = now;

      if (lastTrackedRotated !== isCssRotatedRef.current) {
        lastTrackedRotated = isCssRotatedRef.current;
        onResize();
      }

      fpsFrames++;
      if (now - fpsLastCheck >= 500) {
        setFps(Math.round((fpsFrames * 1000) / (now - fpsLastCheck)));
        fpsFrames = 0;
        fpsLastCheck = now;
      }

      const s = stateRef.current;
      const me = playersRef.current[localPlayer.id];
      const currentlyDead = me?.isDead ?? false;

      if (s.fireCooldown > 0) {
        s.fireCooldown -= dt;
        if (s.fireCooldown < GAME_CONFIG.WEAPON.FIRE_RATE - 0.03) {
          muzzleFlash.visible = false;
        }
      }
      if (s.isFiring && !currentlyDead) fireWeapon();

      if (s.isReloading) {
        s.reloadTimer -= dt;
        if (s.reloadTimer <= 0) {
          s.isReloading = false;
          s.ammo = GAME_CONFIG.WEAPON.MAG_SIZE;
          setIsReloading(false);
          setAmmo(s.ammo);
        }
      }

      if (s.speedBoost > 0) {
        s.speedBoost = Math.max(0, s.speedBoost - dt);
        setSpeedBoostTimer(Math.ceil(s.speedBoost));
      }

      let currentVx = 0;
      let currentVz = 0;

      if (!currentlyDead) {
        let forwardInput = 0;
        let rightInput = 0;
        if (s.keys['KeyW'] || s.keys['ArrowUp']) forwardInput += 1;
        if (s.keys['KeyS'] || s.keys['ArrowDown']) forwardInput -= 1;
        if (s.keys['KeyD'] || s.keys['ArrowRight']) rightInput += 1;
        if (s.keys['KeyA'] || s.keys['ArrowLeft']) rightInput -= 1;

        if (Math.abs(s.joyMove.x) > 0.05 || Math.abs(s.joyMove.y) > 0.05) {
          rightInput = s.joyMove.x;
          forwardInput = -s.joyMove.y;
        }

        moveDirVec.set(rightInput, 0, -forwardInput);
        if (moveDirVec.lengthSq() > 1) moveDirVec.normalize();
        moveDirVec.applyAxisAngle(upAxis, s.yaw);

        const currentSpeed = GAME_CONFIG.MOVE_SPEED * (s.speedBoost > 0 ? 1.35 : 1);
        currentVx = moveDirVec.x * currentSpeed;
        currentVz = moveDirVec.z * currentSpeed;

        s.pos.x += currentVx * dt;
        s.pos.z += currentVz * dt;

        if (s.keys['Space'] && s.onGround) {
          s.vel.y = GAME_CONFIG.JUMP_FORCE;
          s.onGround = false;
        }
        s.vel.y -= GAME_CONFIG.GRAVITY * dt;
        s.pos.y += s.vel.y * dt;

        if (s.pos.y <= GAME_CONFIG.PLAYER_HEIGHT) {
          s.pos.y = GAME_CONFIG.PLAYER_HEIGHT;
          s.vel.y = 0;
          s.onGround = true;
        }

        resolveCollisions(s.pos);

        const isMoving = moveDirVec.lengthSq() > 0.01 && s.onGround;
        if (isMoving) {
          s.bobTimer += dt * 11.5;
        } else {
          s.bobTimer = damp(s.bobTimer, 0, 8, dt);
        }
        s.recoilOffset = damp(s.recoilOffset, 0, 18, dt);
        s.swayX = damp(s.swayX, 0, 12, dt);
        s.swayY = damp(s.swayY, 0, 12, dt);

        const bobX = isMoving ? Math.cos(s.bobTimer) * 0.008 : Math.sin(now * 0.002) * 0.0015;
        const bobY = isMoving ? Math.abs(Math.sin(s.bobTimer)) * 0.01 : Math.cos(now * 0.002) * 0.0015;

        weaponGroup.position.x = damp(weaponGroup.position.x, 0.26 + bobX + s.swayX, 15, dt);
        weaponGroup.position.y = damp(weaponGroup.position.y, -0.23 - bobY + s.swayY, 15, dt);
        weaponGroup.position.z = -0.32 + s.recoilOffset;
        weaponGroup.rotation.x = s.isReloading
          ? damp(weaponGroup.rotation.x, -0.65, 10, dt)
          : damp(weaponGroup.rotation.x, s.recoilOffset * 2.1, 15, dt);
        weaponGroup.rotation.z = damp(weaponGroup.rotation.z, -s.swayX * 3.5, 12, dt);
      }

      camera.position.copy(s.pos);
      camera.rotation.y = s.yaw;
      camera.rotation.x = s.pitch;
      camera.updateMatrixWorld();

      // Cập nhật người chơi khác hoặc AI theo độ khó (Dễ / TB / Khó)
      const activeIds = new Set<string>();
      const movements = remoteMovementsRef.current;

      Object.values(playersRef.current).forEach((rp) => {
        if (rp.id === localPlayer.id) return;
        activeIds.add(rp.id);

        const enemy = getOrCreateEnemy(rp.id, rp.name, rp.hp);
        enemy.group.visible = !rp.isDead;

        if (enemy.hitFlash > 0) {
          enemy.hitFlash = Math.max(0, enemy.hitFlash - dt);
          enemy.armorMat.emissive.setHex(enemy.hitFlash > 0 ? 0xff7b00 : 0x000000);
        }

        const prevX = enemy.group.position.x;
        const prevZ = enemy.group.position.z;
        let isRunning = false;

        if (gameMode === 'ai' && rp.isBot) {
          if (!rp.isDead) {
            const distToPlayer = Math.hypot(s.pos.x - prevX, s.pos.z - prevZ);
            if (distToPlayer < 22) {
              // Hướng về người chơi & di chuyển chiến thuật
              const toPlayerX = s.pos.x - prevX;
              const toPlayerZ = s.pos.z - prevZ;
              const invLen = 1 / Math.max(0.001, Math.hypot(toPlayerX, toPlayerZ));
              const nx = toPlayerX * invLen;
              const nz = toPlayerZ * invLen;

              const strafeX = -nz * enemy.aiStrafeDir;
              const strafeZ = nx * enemy.aiStrafeDir;

              const approachFactor = distToPlayer > 9 ? 0.75 : distToPlayer < 5 ? -0.45 : 0.15;
              const moveX = nx * approachFactor + strafeX * 0.65;
              const moveZ = nz * approachFactor + strafeZ * 0.65;

              aiTargetPos.set(
                prevX + moveX * aiSettings.speed * dt,
                0,
                prevZ + moveZ * aiSettings.speed * dt
              );
              resolveCollisions(aiTargetPos);
              enemy.group.position.x = aiTargetPos.x;
              enemy.group.position.z = aiTargetPos.z;
              isRunning = true;

              const lookYaw = Math.atan2(-toPlayerX, -toPlayerZ);
              enemy.group.rotation.y = dampAngle(enemy.group.rotation.y, lookYaw, 10, dt);

              // AI nổ súng nếu không bị tường chắn
              enemy.aiFireTimer -= dt;
              if (enemy.aiFireTimer <= 0 && !currentlyDead) {
                enemy.aiFireTimer =
                  aiSettings.fireInterval * (0.85 + Math.random() * 0.35);

                aiGunStart.set(enemy.group.position.x, 1.15, enemy.group.position.z);
                dirToEnemyVec.subVectors(s.pos, aiGunStart);
                const dist = dirToEnemyVec.length();
                dirToEnemyVec.normalize();
                dirToEnemyVec.x += (Math.random() - 0.5) * aiSettings.spread;
                dirToEnemyVec.y += (Math.random() - 0.5) * aiSettings.spread * 0.6;
                dirToEnemyVec.z += (Math.random() - 0.5) * aiSettings.spread;
                dirToEnemyVec.normalize();

                raycaster.set(aiGunStart, dirToEnemyVec);
                raycaster.far = dist;
                const hitWall = raycaster.intersectObjects(wallMeshes, false).length > 0;

                const endPt = aiGunStart
                  .clone()
                  .addScaledVector(dirToEnemyVec, Math.min(dist, 35));
                spawnBulletBolt(aiGunStart, endPt);

                if (!hitWall) {
                  // Kiểm tra có trúng người chơi không
                  const closestDistToPlayer = raycaster.ray.distanceSqToPoint(s.pos);
                  if (closestDistToPlayer < 0.72) {
                    const isHead = Math.abs(s.pos.y - GAME_CONFIG.PLAYER_HEIGHT) < 0.12 && Math.random() < 0.18;
                    const dmg = isHead
                      ? Math.round(aiSettings.damage * 1.4)
                      : aiSettings.damage;
                    onApplyAiDamageToLocal(rp.name, dmg, isHead);
                  }
                }
              }
            } else {
              // Tuần tra đến điểm đích
              const dx = enemy.aiWaypoint.x - prevX;
              const dz = enemy.aiWaypoint.z - prevZ;
              const d = Math.hypot(dx, dz);
              if (d < 1.2) {
                enemy.aiWaypoint.set(
                  (Math.random() - 0.5) * 26,
                  0,
                  (Math.random() - 0.5) * 26
                );
              } else {
                aiTargetPos.set(
                  prevX + (dx / d) * aiSettings.speed * 0.8 * dt,
                  0,
                  prevZ + (dz / d) * aiSettings.speed * 0.8 * dt
                );
                resolveCollisions(aiTargetPos);
                enemy.group.position.x = aiTargetPos.x;
                enemy.group.position.z = aiTargetPos.z;
                enemy.group.rotation.y = dampAngle(
                  enemy.group.rotation.y,
                  Math.atan2(-dx, -dz),
                  8,
                  dt
                );
                isRunning = true;
              }
            }
          }
        } else {
          const mov = movements[rp.id];
          let targetX = rp.x;
          let targetY = rp.y;
          let targetZ = rp.z;
          let targetYaw = rp.yaw;
          let speedSq = 0;

          if (mov) {
            const ageSec = Math.min(0.14, Math.max(0, (now - mov.updatedAt) / 1000));
            targetX = mov.x + mov.vx * ageSec;
            targetY = rp.y;
            targetZ = mov.z + mov.vz * ageSec;
            targetYaw = mov.yaw;
            speedSq = mov.vx * mov.vx + mov.vz * mov.vz;
          }

          const distJumpSq = (targetX - prevX) ** 2 + (targetZ - prevZ) ** 2;
          if (distJumpSq > 36) {
            enemy.group.position.set(targetX, targetY - GAME_CONFIG.PLAYER_HEIGHT, targetZ);
            enemy.group.rotation.y = targetYaw;
          } else {
            enemy.group.position.x = damp(enemy.group.position.x, targetX, 20, dt);
            enemy.group.position.z = damp(enemy.group.position.z, targetZ, 20, dt);
            enemy.group.position.y = damp(
              enemy.group.position.y,
              targetY - GAME_CONFIG.PLAYER_HEIGHT,
              20,
              dt
            );
            enemy.group.rotation.y = dampAngle(enemy.group.rotation.y, targetYaw, 20, dt);
          }

          const frameSpeed =
            Math.hypot(enemy.group.position.x - prevX, enemy.group.position.z - prevZ) /
            Math.max(dt, 0.001);
          isRunning = speedSq > 0.25 || frameSpeed > 0.4;
        }

        const isAirborne = enemy.group.position.y > 0.15;
        if (isAirborne) {
          enemy.leftLegPivot.rotation.x = damp(enemy.leftLegPivot.rotation.x, 0.45, 14, dt);
          enemy.rightLegPivot.rotation.x = damp(enemy.rightLegPivot.rotation.x, -0.35, 14, dt);
          enemy.torsoGroup.rotation.x = damp(enemy.torsoGroup.rotation.x, 0.12, 12, dt);
        } else if (isRunning) {
          enemy.walkPhase += dt * 14.5;
          const swing = Math.sin(enemy.walkPhase) * 0.68;
          const bounce = Math.abs(Math.sin(enemy.walkPhase)) * 0.045;
          enemy.leftLegPivot.rotation.x = swing;
          enemy.rightLegPivot.rotation.x = -swing;
          enemy.hipGroup.position.y = 0.72 + bounce;
          enemy.torsoGroup.rotation.x = damp(enemy.torsoGroup.rotation.x, 0.1, 12, dt);
          enemy.torsoGroup.rotation.z = Math.cos(enemy.walkPhase) * 0.04;
        } else {
          enemy.leftLegPivot.rotation.x = damp(enemy.leftLegPivot.rotation.x, 0, 12, dt);
          enemy.rightLegPivot.rotation.x = damp(enemy.rightLegPivot.rotation.x, 0, 12, dt);
          enemy.hipGroup.position.y = 0.72 + Math.sin(now * 0.0035) * 0.012;
          enemy.torsoGroup.rotation.x = damp(enemy.torsoGroup.rotation.x, 0, 12, dt);
          enemy.torsoGroup.rotation.z = damp(enemy.torsoGroup.rotation.z, 0, 12, dt);
        }
      });

      enemyMeshes.forEach((val, id) => {
        if (!activeIds.has(id)) {
          scene.remove(val.group);
          val.armorMat.dispose();
          val.nameTex.dispose();
          val.nameMat.dispose();
          enemyMeshes.delete(id);
        }
      });

      // Kiểm tra tâm ngắm có dính người chơi/địch không -> hiện vòng tâm vàng (không tự bắn)
      let isAimingAtEnemy = false;
      if (!currentlyDead) {
        const threshold = isMobile ? 0.13 : 0.08;
        enemyMeshes.forEach((enemy) => {
          if (!enemy.group.visible || isAimingAtEnemy) return;
          targetAimVec.copy(enemy.group.position);
          targetAimVec.y += 1.15;

          projVec.copy(targetAimVec).project(camera);
          if (projVec.z <= 0 || projVec.z >= 1) return;

          const screenDist = Math.hypot(projVec.x, projVec.y);
          if (screenDist < threshold) {
            dirToEnemyVec.subVectors(targetAimVec, camera.position);
            const distToEnemy = dirToEnemyVec.length();
            dirToEnemyVec.normalize();
            raycaster.set(camera.position, dirToEnemyVec);
            raycaster.far = distToEnemy;
            const blocked = raycaster.intersectObjects(wallMeshes, false).length > 0;
            if (!blocked) {
              isAimingAtEnemy = true;
            }
          }
        });
      }

      if (isAimingAtEnemy !== lastYellowState) {
        lastYellowState = isAimingAtEnemy;
        setAimOnEnemyYellow(isAimingAtEnemy);
      }

      // Cập nhật đường bay đạn 3D & tia lửa
      for (const b of bulletPool) {
        if (!b.active) continue;
        b.progress += dt / b.duration;
        if (b.progress >= 1) {
          b.active = false;
          b.mesh.visible = false;
        } else {
          b.mesh.position.lerpVectors(b.start, b.end, b.progress);
        }
      }

      for (const sp of sparkPool) {
        if (sp.life <= 0) continue;
        sp.life -= dt;
        if (sp.life <= 0) {
          sp.mesh.visible = false;
        } else {
          sp.vel.y -= 14 * dt;
          sp.mesh.position.addScaledVector(sp.vel, dt);
          sp.mesh.scale.setScalar(sp.life / 0.22);
        }
      }

      for (const item of activeItems) {
        if (item.active) {
          item.mesh.rotation.y += dt * 2.2;
          item.mesh.position.y = 0.85 + Math.sin(now * 0.004) * 0.12;

          if (!currentlyDead) {
            const distSq = (s.pos.x - item.pad.x) ** 2 + (s.pos.z - item.pad.z) ** 2;
            if (distSq < 1.3) {
              item.active = false;
              item.mesh.visible = false;
              item.respawnTimer = GAME_CONFIG.ITEM_RESPAWN_TIME;

              const currentHp = me?.hp ?? GAME_CONFIG.MAX_HP;
              const currentShield = me?.shield ?? 0;

              if (item.type === 'heal') {
                onSyncLocalVitals(Math.min(GAME_CONFIG.MAX_HP, currentHp + 40), currentShield);
              } else if (item.type === 'shield') {
                onSyncLocalVitals(currentHp, Math.min(GAME_CONFIG.MAX_SHIELD, currentShield + 30));
              } else if (item.type === 'speed') {
                s.speedBoost = 6;
                setSpeedBoostTimer(6);
              }
            }
          }
        } else {
          item.respawnTimer -= dt;
          if (item.respawnTimer <= 0) {
            const nextType = itemTypes[Math.floor(Math.random() * itemTypes.length)];
            item.type = nextType;
            (item.mesh.material as THREE.MeshBasicMaterial).color.setHex(itemColors[nextType]);
            item.active = true;
            item.mesh.visible = true;
          }
        }
      }

      networkTickTimer += dt;
      if (networkTickTimer >= 0.033 && !currentlyDead) {
        networkTickTimer = 0;
        onBroadcastMove({
          x: Number(s.pos.x.toFixed(2)),
          y: Number(s.pos.y.toFixed(2)),
          z: Number(s.pos.z.toFixed(2)),
          yaw: Number(s.yaw.toFixed(3)),
          vx: Number(currentVx.toFixed(2)),
          vz: Number(currentVz.toFixed(2)),
        });
      }

      renderer.render(scene, camera);
    };

    animId = requestAnimationFrame(animate);

    return () => {
      cancelAnimationFrame(animId);
      if (redTimeoutId) clearTimeout(redTimeoutId);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mousedown', onMouseDown);
      window.removeEventListener('mouseup', onMouseUp);
      document.removeEventListener('pointerlockchange', onPointerLockChange);
      window.removeEventListener('resize', onResize);
      enemyMeshes.forEach((val) => {
        val.armorMat.dispose();
        val.nameTex.dispose();
        val.nameMat.dispose();
      });
      skyTex.dispose();
      chestGeo.dispose();
      vestGeo.dispose();
      shoulderGeo.dispose();
      backpackGeo.dispose();
      headGeo.dispose();
      helmetCapGeo.dispose();
      visorGeo.dispose();
      upperArmGeo.dispose();
      legGeo.dispose();
      bootGeo.dispose();
      bulletCoreGeo.dispose();
      bulletGlowGeo.dispose();
      bulletCoreMat.dispose();
      bulletGlowMat.dispose();
      sparkGeo.dispose();
      wallSparkMat.dispose();
      hitSparkMat.dispose();
      floorTex.dispose();
      wallTex.dispose();
      crateTex.dispose();
      renderer.dispose();
      if (container.contains(renderer.domElement)) {
        container.removeChild(renderer.domElement);
      }
    };
  }, [
    aiDifficulty,
    gameMode,
    highQuality,
    isMobile,
    localPlayer.id,
    onApplyAiDamageToLocal,
    onBroadcastHit,
    onBroadcastMove,
    onSyncLocalVitals,
    remoteMovementsRef,
    triggerReload,
  ]);

  const requestLock = () => {
    if (!isMobile && mountRef.current?.firstChild) {
      (mountRef.current.firstChild as HTMLElement).requestPointerLock?.();
    }
  };

  const mapTouchCoords = (t: React.Touch) => {
    if (isCssRotatedRef.current) {
      return {
        x: t.clientY,
        y: window.innerWidth - t.clientX,
        viewW: window.innerHeight,
      };
    }
    return {
      x: t.clientX,
      y: t.clientY,
      viewW: window.innerWidth,
    };
  };

  const leftTouchId = useRef<number | null>(null);
  const leftOrigin = useRef({ x: 0, y: 0 });
  const rightTouchId = useRef<number | null>(null);
  const rightLast = useRef({ x: 0, y: 0 });
  const [joyKnob, setJoyKnob] = useState({ x: 0, y: 0 });

  const handleTouchStart = (e: React.TouchEvent) => {
    for (let i = 0; i < e.changedTouches.length; i++) {
      const raw = e.changedTouches[i];
      const pt = mapTouchCoords(raw);
      if (pt.x < pt.viewW * 0.45 && leftTouchId.current === null) {
        leftTouchId.current = raw.identifier;
        leftOrigin.current = { x: pt.x, y: pt.y };
      } else if (pt.x >= pt.viewW * 0.45 && rightTouchId.current === null) {
        rightTouchId.current = raw.identifier;
        rightLast.current = { x: pt.x, y: pt.y };
      }
    }
  };

  const handleTouchMove = (e: React.TouchEvent) => {
    for (let i = 0; i < e.changedTouches.length; i++) {
      const raw = e.changedTouches[i];
      const pt = mapTouchCoords(raw);
      if (raw.identifier === leftTouchId.current) {
        const maxRadius = 40;
        const dx = THREE.MathUtils.clamp(pt.x - leftOrigin.current.x, -maxRadius, maxRadius);
        const dy = THREE.MathUtils.clamp(pt.y - leftOrigin.current.y, -maxRadius, maxRadius);
        setJoyKnob({ x: dx, y: dy });
        stateRef.current.joyMove = { x: dx / maxRadius, y: dy / maxRadius };
      } else if (raw.identifier === rightTouchId.current) {
        const dx = pt.x - rightLast.current.x;
        const dy = pt.y - rightLast.current.y;
        rightLast.current = { x: pt.x, y: pt.y };
        const sens = aimOnEnemyYellow ? 0.0042 : 0.0056;
        stateRef.current.yaw -= dx * sens;
        stateRef.current.pitch = THREE.MathUtils.clamp(
          stateRef.current.pitch - dy * sens * 0.85,
          -Math.PI / 2.2,
          Math.PI / 2.2
        );
      }
    }
  };

  const handleTouchEnd = (e: React.TouchEvent) => {
    for (let i = 0; i < e.changedTouches.length; i++) {
      const raw = e.changedTouches[i];
      if (raw.identifier === leftTouchId.current) {
        leftTouchId.current = null;
        setJoyKnob({ x: 0, y: 0 });
        stateRef.current.joyMove = { x: 0, y: 0 };
      } else if (raw.identifier === rightTouchId.current) {
        rightTouchId.current = null;
      }
    }
  };

  const formatTime = (sec: number) => {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${m}:${s < 10 ? '0' : ''}${s}`;
  };

  return (
    <div
      style={
        isCssRotated
          ? {
              position: 'fixed',
              top: 0,
              left: 0,
              width: '100vh',
              height: '100vw',
              transform: 'rotate(90deg) translateY(-100%)',
              transformOrigin: 'top left',
            }
          : undefined
      }
      className={`${
        isCssRotated ? '' : 'relative w-full h-screen'
      } overflow-hidden bg-sky-950 select-none touch-none font-sans`}
      onTouchStart={isMobile ? handleTouchStart : undefined}
      onTouchMove={isMobile ? handleTouchMove : undefined}
      onTouchEnd={isMobile ? handleTouchEnd : undefined}
    >
      <div ref={mountRef} onClick={requestLock} className="w-full h-full cursor-crosshair" />

      {damageFlash && (
        <div className="pointer-events-none absolute inset-0 border-[12px] border-rose-600/50 bg-rose-600/10 transition-opacity" />
      )}

      {/* Hồng tâm giữa màn hình: Vòng vàng khi dính người chơi/địch; Tâm đỏ khi bắn trúng địch */}
      {!isDead && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
          <div className="relative flex items-center justify-center">
            <div
              className={`rounded-full border-2 transition-all duration-100 ${
                aimOnEnemyYellow
                  ? 'w-9 h-9 border-amber-400 scale-100 opacity-95 shadow-[0_0_10px_rgba(250,204,21,0.75)]'
                  : 'w-4 h-4 border-white/30 scale-75 opacity-55'
              }`}
            />
            <div
              className={`absolute w-1.5 h-1.5 rounded-full transition-colors duration-100 ${
                aimOnEnemyYellow ? 'bg-amber-400' : 'bg-emerald-400 shadow-[0_0_4px_#000]'
              }`}
            />
            <div
              className={`absolute -top-3.5 w-0.5 h-2 transition-colors ${
                aimOnEnemyYellow ? 'bg-amber-400' : 'bg-white/85'
              }`}
            />
            <div
              className={`absolute -bottom-3.5 w-0.5 h-2 transition-colors ${
                aimOnEnemyYellow ? 'bg-amber-400' : 'bg-white/85'
              }`}
            />
            <div
              className={`absolute -left-3.5 h-0.5 w-2 transition-colors ${
                aimOnEnemyYellow ? 'bg-amber-400' : 'bg-white/85'
              }`}
            />
            <div
              className={`absolute -right-3.5 h-0.5 w-2 transition-colors ${
                aimOnEnemyYellow ? 'bg-amber-400' : 'bg-white/85'
              }`}
            />

            {/* Tâm đỏ xác nhận bắn trúng địch */}
            {hitMarkerRed !== 'none' && (
              <Crosshair
                className={`absolute w-8 h-8 transition-transform scale-115 ${
                  hitMarkerRed === 'head' ? 'text-rose-400' : 'text-red-500'
                }`}
              />
            )}
          </div>
        </div>
      )}

      {/* Thanh thông tin trên cùng */}
      <div className="absolute top-2.5 inset-x-3 flex items-start justify-between pointer-events-none z-10">
        <div className="flex flex-col gap-1.5">
          <div className="flex items-center gap-2 bg-slate-900/80 backdrop-blur-md border border-slate-700/70 px-2.5 py-1 rounded-xl text-white text-xs">
            <span className="font-mono font-bold text-amber-400">{formatTime(timeLeft)}</span>
            <span className="text-slate-600">|</span>
            <span>
              Hạ gục: <strong className="text-emerald-400">{kills}</strong>/
              {GAME_CONFIG.TARGET_KILLS}
            </span>
            <span className="text-slate-600">|</span>
            <span className="font-mono text-[11px] text-sky-400">{fps} FPS</span>
          </div>

          <div className="flex flex-col gap-1">
            {killFeed.map((ev) => (
              <div
                key={ev.id}
                className="bg-slate-900/85 border border-slate-800 px-2.5 py-0.5 rounded-lg text-[11px] text-slate-200 w-fit"
              >
                <strong className="text-emerald-400">{ev.killerName}</strong>{' '}
                {ev.isHeadshot ? 'Headshot' : 'hạ gục'}{' '}
                <strong className="text-rose-400">{ev.victimName}</strong>
              </div>
            ))}
          </div>
        </div>

        <div className="flex items-center gap-1.5 pointer-events-auto">
          {isMobile && (
            <button
              onClick={toggleLandscapeRotation}
              title="Xoay ngang màn hình (dùng được cả khi máy khóa xoay)"
              className="flex items-center gap-1 bg-sky-500/25 hover:bg-sky-500/35 border border-sky-400/50 text-sky-200 px-2.5 py-1.5 rounded-xl text-[11px] font-bold"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Xoay ngang
            </button>
          )}

          <button
            onClick={() => setHighQuality((v) => !v)}
            className="flex items-center gap-1 bg-slate-900/80 hover:bg-slate-800 border border-slate-700 text-slate-200 px-2 py-1.5 rounded-xl text-[11px] font-medium"
          >
            <Sparkles className="w-3.5 h-3.5 text-amber-400" />
            {highQuality ? 'Đẹp' : 'Mượt'}
          </button>

          <button
            onClick={() => setIsMobile((v) => !v)}
            title="Chuyển điều khiển PC / Cảm ứng"
            className="bg-slate-900/80 hover:bg-slate-800 border border-slate-700 text-slate-200 p-1.5 rounded-xl"
          >
            {isMobile ? (
              <Smartphone className="w-4 h-4 text-sky-400" />
            ) : (
              <Monitor className="w-4 h-4 text-emerald-400" />
            )}
          </button>

          <button
            onClick={onLeaveRoom}
            className="flex items-center gap-1 bg-rose-600/90 hover:bg-rose-500 text-white px-2.5 py-1.5 rounded-xl text-[11px] font-semibold"
          >
            <LogOut className="w-3.5 h-3.5" />
            Thoát
          </button>
        </div>
      </div>

      {/* Góc dưới trái: Máu & Giáp */}
      <div className="absolute bottom-3 left-3 pointer-events-none flex flex-col gap-1 z-10">
        {speedBoostTimer > 0 && (
          <div className="inline-flex items-center gap-1 bg-amber-500/20 border border-amber-400/50 text-amber-300 px-2 py-0.5 rounded-lg text-[11px] font-semibold w-fit">
            <Zap className="w-3 h-3" /> Tăng tốc ({speedBoostTimer}s)
          </div>
        )}

        <div className="bg-slate-900/80 backdrop-blur-md border border-slate-700/70 p-2 rounded-xl w-40 sm:w-48 space-y-1.5">
          {shield > 0 && (
            <div className="space-y-0.5">
              <div className="flex justify-between text-[11px] font-bold text-sky-400">
                <span className="flex items-center gap-1">
                  <Shield className="w-3 h-3" /> GIÁP
                </span>
                <span>{shield}</span>
              </div>
              <div className="h-1 bg-slate-800 rounded-full overflow-hidden">
                <div
                  className="h-full bg-sky-400 transition-all duration-150"
                  style={{ width: `${(shield / GAME_CONFIG.MAX_SHIELD) * 100}%` }}
                />
              </div>
            </div>
          )}

          <div className="space-y-0.5">
            <div className="flex justify-between text-xs font-bold text-white">
              <span className="flex items-center gap-1 text-emerald-400">
                <Heart className="w-3.5 h-3.5 fill-emerald-400" /> MÁU
              </span>
              <span>{hp}</span>
            </div>
            <div className="h-2 bg-slate-800 rounded-full overflow-hidden">
              <div
                className={`h-full transition-all duration-150 ${
                  hp > 35 ? 'bg-emerald-500' : 'bg-rose-500'
                }`}
                style={{ width: `${(hp / GAME_CONFIG.MAX_HP) * 100}%` }}
              />
            </div>
          </div>
        </div>
      </div>

      {/* Đạn trên PC */}
      {!isMobile && (
        <div className="absolute bottom-3 right-3 pointer-events-none bg-slate-900/80 backdrop-blur-md border border-slate-700/70 px-3.5 py-2 rounded-xl text-right">
          <div className="text-[10px] uppercase tracking-wider text-slate-400 font-semibold">
            {isReloading ? 'Đang thay đạn...' : 'Súng trường'}
          </div>
          <div className="text-xl font-mono font-extrabold text-white">
            <span className={ammo <= 7 ? 'text-rose-400' : 'text-white'}>{ammo}</span>
            <span className="text-xs text-slate-400"> / {GAME_CONFIG.WEAPON.MAG_SIZE}</span>
          </div>
        </div>
      )}

      {/* Bộ điều khiển cảm ứng Mobile */}
      {isMobile && !isDead && (
        <>
          <div className="absolute bottom-20 left-7 w-24 h-24 rounded-full border-2 border-white/25 bg-white/10 pointer-events-none flex items-center justify-center">
            <div
              className="w-10 h-10 rounded-full bg-white/45 backdrop-blur-sm transition-transform duration-75"
              style={{ transform: `translate(${joyKnob.x}px, ${joyKnob.y}px)` }}
            />
          </div>

          <div className="absolute bottom-4 right-4 flex items-end gap-3 pointer-events-auto z-10">
            <div className="flex flex-col gap-2.5">
              <button
                onTouchStart={(e) => {
                  e.stopPropagation();
                  triggerReload();
                }}
                className="w-11 h-11 rounded-full bg-slate-800/85 border border-slate-600 text-white flex flex-col items-center justify-center active:scale-95"
              >
                <RotateCw className={`w-3.5 h-3.5 ${isReloading ? 'animate-spin text-amber-400' : ''}`} />
                <span className="text-[9px] font-mono">{ammo}</span>
              </button>

              <button
                onTouchStart={(e) => {
                  e.stopPropagation();
                  if (stateRef.current.onGround) {
                    stateRef.current.vel.y = GAME_CONFIG.JUMP_FORCE;
                    stateRef.current.onGround = false;
                  }
                }}
                className="w-11 h-11 rounded-full bg-slate-800/85 border border-slate-600 text-white text-[11px] font-bold active:scale-95"
              >
                NHẢY
              </button>
            </div>

            <button
              onTouchStart={(e) => {
                e.stopPropagation();
                stateRef.current.isFiring = true;
                const raw = e.changedTouches[0];
                if (raw && rightTouchId.current === null) {
                  const pt = mapTouchCoords(raw);
                  rightTouchId.current = raw.identifier;
                  rightLast.current = { x: pt.x, y: pt.y };
                }
              }}
              onTouchEnd={(e) => {
                e.stopPropagation();
                stateRef.current.isFiring = false;
                const raw = e.changedTouches[0];
                if (raw && raw.identifier === rightTouchId.current) {
                  rightTouchId.current = null;
                }
              }}
              className="w-18 h-18 rounded-full bg-rose-600/90 active:bg-rose-500 border-2 border-rose-300/60 shadow-lg text-white font-extrabold text-sm tracking-wide flex items-center justify-center active:scale-95"
            >
              BẮN
            </button>
          </div>
        </>
      )}

      {/* Màn hình chờ hồi sinh 3 giây */}
      {isDead && (
        <div className="absolute inset-0 bg-rose-950/65 backdrop-blur-sm flex items-center justify-center z-30 pointer-events-none">
          <div className="text-center space-y-2 text-white">
            <Skull className="w-12 h-12 text-rose-400 mx-auto animate-bounce" />
            <h2 className="text-2xl font-black">Bạn đã bị hạ gục!</h2>
            <p className="text-sm text-rose-200">Đang hồi sinh sau 3 giây...</p>
          </div>
        </div>
      )}

      {/* Màn hình khóa chuột PC */}
      {!isMobile && !isLocked && !isDead && (
        <div
          onClick={requestLock}
          className="absolute inset-0 bg-slate-950/70 backdrop-blur-sm flex items-center justify-center cursor-pointer z-20"
        >
          <div className="bg-slate-900 border border-slate-700 p-6 rounded-2xl max-w-sm text-center space-y-3 shadow-2xl">
            <div className="text-xs font-mono text-sky-400">
              {gameMode === 'ai' ? `ĐẤU AI: ${aiDifficulty.toUpperCase()}` : `MÃ PHÒNG: ${roomCode}`}
            </div>
            <h2 className="text-xl font-bold text-white">Bấm vào màn hình để chiến đấu</h2>
            <p className="text-xs text-slate-300 leading-relaxed">
              <strong className="text-white">WASD / Mũi tên</strong>: Di chuyển &bull;{' '}
              <strong className="text-white">Chuột trái / F</strong>: Bắn &bull;{' '}
              <strong className="text-white">Space</strong>: Nhảy &bull;{' '}
              <strong className="text-white">R</strong>: Thay đạn
            </p>
            <button className="w-full py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-sm">
              Vào góc nhìn thứ nhất
            </button>
          </div>
        </div>
      )}
    </div>
  );
}