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
import { PlayerState, KillEvent } from '@/hooks/useMultiplayer';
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
} from 'lucide-react';

interface FpsArenaProps {
  roomCode: string;
  localPlayer: { id: string; name: string };
  players: Record<string, PlayerState>;
  killFeed: KillEvent[];
  incomingDamageTick: number;
  onBroadcastMove: (data: { x: number; y: number; z: number; yaw: number }) => void;
  onBroadcastHit: (targetId: string, damage: number, isHeadshot: boolean) => void;
  onSyncLocalVitals: (hp: number, shield: number) => void;
  onMatchTimeout: () => void;
  onLeaveRoom: () => void;
}

function damp(current: number, target: number, lambda: number, dt: number) {
  return THREE.MathUtils.lerp(current, target, 1 - Math.exp(-lambda * dt));
}

export default function FpsArena({
  roomCode,
  localPlayer,
  players,
  killFeed,
  incomingDamageTick,
  onBroadcastMove,
  onBroadcastHit,
  onSyncLocalVitals,
  onMatchTimeout,
  onLeaveRoom,
}: FpsArenaProps) {
  const mountRef = useRef<HTMLDivElement>(null);

  const [isMobile, setIsMobile] = useState(false);
  const [highQuality, setHighQuality] = useState(true);
  const [isLocked, setIsLocked] = useState(false);

  const [fps, setFps] = useState(60);
  const [ammo, setAmmo] = useState(GAME_CONFIG.WEAPON.MAG_SIZE);
  const [isReloading, setIsReloading] = useState(false);
  const [speedBoostTimer, setSpeedBoostTimer] = useState(0);
  const [hitMarker, setHitMarker] = useState<'none' | 'body' | 'head'>('none');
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
    bobTimer: 0,
    speedBoost: 0,
    keys: {} as Record<string, boolean>,
    joyMove: { x: 0, y: 0 },
  });

  const playersRef = useRef(players);
  useEffect(() => {
    playersRef.current = players;
  }, [players]);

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
    const touchDevice = 'ontouchstart' in window || navigator.maxTouchPoints > 0;
    setIsMobile(touchDevice);
    if (touchDevice) setHighQuality(false);
  }, []);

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

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x0b1220);
    scene.fog = new THREE.Fog(0x0b1220, 18, 48);

    const camera = new THREE.PerspectiveCamera(
      75,
      container.clientWidth / container.clientHeight,
      0.1,
      65
    );
    camera.rotation.order = 'YXZ';

    const renderer = new THREE.WebGLRenderer({
      antialias: highQuality && !isMobile,
      powerPreference: 'high-performance',
      stencil: false,
    });
    const maxDpr = highQuality ? (isMobile ? 1.5 : 2) : isMobile ? 1.1 : 1.35;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, maxDpr));
    renderer.setSize(container.clientWidth, container.clientHeight);
    renderer.shadowMap.enabled = false;
    container.appendChild(renderer.domElement);

    const hemiLight = new THREE.HemisphereLight(0xf1f5f9, 0x1e293b, 1.15);
    scene.add(hemiLight);

    const dirLight = new THREE.DirectionalLight(0xe0f2fe, 0.85);
    dirLight.position.set(16, 28, 12);
    scene.add(dirLight);

    const { floorTex, wallTex, crateTex } = createArenaTextures();

    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(GAME_CONFIG.MAP_SIZE, GAME_CONFIG.MAP_SIZE),
      new THREE.MeshLambertMaterial({ map: floorTex })
    );
    floor.rotation.x = -Math.PI / 2;
    scene.add(floor);

    const wallMeshes: THREE.Mesh[] = [];
    const wallMat = new THREE.MeshLambertMaterial({ map: wallTex });
    const crateMat = new THREE.MeshLambertMaterial({ map: crateTex });
    const pillarMat = new THREE.MeshLambertMaterial({ map: wallTex, color: 0x94a3b8 });

    MAP_WALLS.forEach((w) => {
      const geo = new THREE.BoxGeometry(w.w, w.h, w.d);
      const mat = w.kind === 'crate' ? crateMat : w.kind === 'pillar' ? pillarMat : wallMat;
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.set(w.x, w.y, w.z);
      scene.add(mesh);
      wallMeshes.push(mesh);
    });

    const weaponGroup = new THREE.Group();
    const gunBody = new THREE.Mesh(
      new THREE.BoxGeometry(0.08, 0.1, 0.48),
      new THREE.MeshLambertMaterial({ color: 0x1e293b })
    );
    const gunStripe = new THREE.Mesh(
      new THREE.BoxGeometry(0.084, 0.02, 0.36),
      new THREE.MeshBasicMaterial({ color: 0x38bdf8 })
    );
    gunStripe.position.set(0, 0.02, -0.02);

    const gunBarrel = new THREE.Mesh(
      new THREE.CylinderGeometry(0.015, 0.015, 0.25, 8),
      new THREE.MeshLambertMaterial({ color: 0x64748b })
    );
    gunBarrel.rotation.x = Math.PI / 2;
    gunBarrel.position.set(0, 0.02, -0.32);

    const muzzleFlash = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.06, 0),
      new THREE.MeshBasicMaterial({ color: 0xfbbf24 })
    );
    muzzleFlash.position.set(0, 0.02, -0.46);
    muzzleFlash.visible = false;

    weaponGroup.add(gunBody, gunStripe, gunBarrel, muzzleFlash);
    weaponGroup.position.set(0.24, -0.22, -0.42);
    camera.add(weaponGroup);
    scene.add(camera);

    const tracerPool: { line: THREE.Line; life: number }[] = [];
    const tracerMat = new THREE.LineBasicMaterial({ color: 0xfde047 });
    for (let i = 0; i < 15; i++) {
      const geo = new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(),
        new THREE.Vector3(),
      ]);
      const line = new THREE.Line(geo, tracerMat);
      line.visible = false;
      scene.add(line);
      tracerPool.push({ line, life: 0 });
    }
    let tracerIdx = 0;

    const spawnTracer = (start: THREE.Vector3, end: THREE.Vector3) => {
      const item = tracerPool[tracerIdx];
      tracerIdx = (tracerIdx + 1) % tracerPool.length;
      item.line.geometry.setFromPoints([start, end]);
      item.line.visible = true;
      item.life = 0.06;
    };

    const itemTypes: ItemType[] = ['heal', 'shield', 'speed'];
    const itemColors: Record<ItemType, number> = {
      heal: 0x22c55e,
      shield: 0x38bdf8,
      speed: 0xfacc15,
    };

    const activeItems = ITEM_PADS.map((pad, idx) => {
      const padBase = new THREE.Mesh(
        new THREE.CylinderGeometry(0.7, 0.85, 0.1, 14),
        new THREE.MeshBasicMaterial({ color: 0x334155 })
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

    const enemyMeshes = new Map<
      string,
      { group: THREE.Group; body: THREE.Mesh; head: THREE.Mesh }
    >();

    const getOrCreateEnemy = (id: string) => {
      let existing = enemyMeshes.get(id);
      if (!existing) {
        const group = new THREE.Group();

        const body = new THREE.Mesh(
          new THREE.BoxGeometry(0.65, 1.15, 0.4),
          new THREE.MeshLambertMaterial({ color: 0xf43f5e })
        );
        body.position.y = 0.65;
        body.userData = { playerId: id, isHead: false };

        const head = new THREE.Mesh(
          new THREE.BoxGeometry(0.42, 0.42, 0.42),
          new THREE.MeshLambertMaterial({ color: 0xfecdd3 })
        );
        head.position.y = 1.48;
        head.userData = { playerId: id, isHead: true };

        const shadowDisc = new THREE.Mesh(
          new THREE.CircleGeometry(0.45, 12),
          new THREE.MeshBasicMaterial({ color: 0x020617, transparent: true, opacity: 0.45 })
        );
        shadowDisc.rotation.x = -Math.PI / 2;
        shadowDisc.position.y = 0.02;

        group.add(body, head, shadowDisc);
        scene.add(group);
        existing = { group, body, head };
        enemyMeshes.set(id, existing);
      }
      return existing;
    };

    const raycaster = new THREE.Raycaster();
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
      s.recoilOffset = 0.07;
      muzzleFlash.visible = true;
      setAmmo(s.ammo);

      raycaster.setFromCamera(new THREE.Vector2(0, 0), camera);
      raycaster.far = GAME_CONFIG.WEAPON.RANGE;

      const enemyHitboxes: THREE.Object3D[] = [];
      enemyMeshes.forEach((e) => {
        if (e.group.visible) enemyHitboxes.push(e.body, e.head);
      });

      const wallHits = raycaster.intersectObjects(wallMeshes, false);
      const enemyHits = raycaster.intersectObjects(enemyHitboxes, false);

      const wallDist = wallHits.length > 0 ? wallHits[0].distance : Infinity;
      const enemyHit = enemyHits.length > 0 ? enemyHits[0] : null;

      const muzzleWorldPos = new THREE.Vector3();
      muzzleFlash.getWorldPosition(muzzleWorldPos);

      if (enemyHit && enemyHit.distance < wallDist) {
        spawnTracer(muzzleWorldPos, enemyHit.point);
        const targetId = enemyHit.object.userData.playerId as string;
        const isHead = Boolean(enemyHit.object.userData.isHead);
        const dmg = Math.round(
          GAME_CONFIG.WEAPON.DAMAGE *
            (isHead ? GAME_CONFIG.WEAPON.HEADSHOT_MULTIPLIER : 1)
        );
        onBroadcastHit(targetId, dmg, isHead);

        setHitMarker(isHead ? 'head' : 'body');
        setTimeout(() => setHitMarker('none'), 120);
      } else if (wallHits.length > 0) {
        spawnTracer(muzzleWorldPos, wallHits[0].point);
      } else {
        const farPoint = raycaster.ray.origin
          .clone()
          .add(raycaster.ray.direction.clone().multiplyScalar(40));
        spawnTracer(muzzleWorldPos, farPoint);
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
      const sensitivity = 0.0022;
      stateRef.current.yaw -= e.movementX * sensitivity;
      stateRef.current.pitch = THREE.MathUtils.clamp(
        stateRef.current.pitch - e.movementY * sensitivity,
        -Math.PI / 2.2,
        Math.PI / 2.2
      );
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
      if (!container) return;
      camera.aspect = container.clientWidth / container.clientHeight;
      camera.updateProjectionMatrix();
      renderer.setSize(container.clientWidth, container.clientHeight);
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

    const animate = (now: number) => {
      animId = requestAnimationFrame(animate);
      const dt = Math.min((now - lastTime) / 1000, 0.05);
      lastTime = now;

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

        const moveDir = new THREE.Vector3(rightInput, 0, -forwardInput);
        if (moveDir.lengthSq() > 1) moveDir.normalize();
        moveDir.applyAxisAngle(new THREE.Vector3(0, 1, 0), s.yaw);

        const currentSpeed = GAME_CONFIG.MOVE_SPEED * (s.speedBoost > 0 ? 1.35 : 1);
        s.pos.x += moveDir.x * currentSpeed * dt;
        s.pos.z += moveDir.z * currentSpeed * dt;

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

        const isMoving = moveDir.lengthSq() > 0.01 && s.onGround;
        if (isMoving) {
          s.bobTimer += dt * 11;
        } else {
          s.bobTimer = damp(s.bobTimer, 0, 8, dt);
        }
        s.recoilOffset = damp(s.recoilOffset, 0, 18, dt);

        const bobX = isMoving ? Math.cos(s.bobTimer) * 0.012 : 0;
        const bobY = isMoving ? Math.abs(Math.sin(s.bobTimer)) * 0.014 : 0;
        weaponGroup.position.x = damp(weaponGroup.position.x, 0.24 + bobX, 15, dt);
        weaponGroup.position.y = damp(weaponGroup.position.y, -0.22 - bobY, 15, dt);
        weaponGroup.position.z = -0.42 + s.recoilOffset;
        weaponGroup.rotation.x = s.isReloading
          ? damp(weaponGroup.rotation.x, -0.65, 10, dt)
          : damp(weaponGroup.rotation.x, s.recoilOffset * 2.2, 15, dt);
      }

      camera.position.copy(s.pos);
      camera.rotation.y = s.yaw;
      camera.rotation.x = s.pitch;

      for (const t of tracerPool) {
        if (t.line.visible) {
          t.life -= dt;
          if (t.life <= 0) t.line.visible = false;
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

      const activeIds = new Set<string>();
      Object.values(playersRef.current).forEach((rp) => {
        if (rp.id === localPlayer.id) return;
        activeIds.add(rp.id);
        const enemy = getOrCreateEnemy(rp.id);
        enemy.group.visible = !rp.isDead;
        enemy.group.position.x = damp(enemy.group.position.x, rp.x, 16, dt);
        enemy.group.position.z = damp(enemy.group.position.z, rp.z, 16, dt);
        enemy.group.position.y = damp(
          enemy.group.position.y,
          rp.y - GAME_CONFIG.PLAYER_HEIGHT,
          16,
          dt
        );
        enemy.group.rotation.y = damp(enemy.group.rotation.y, rp.yaw, 16, dt);
      });

      enemyMeshes.forEach((val, id) => {
        if (!activeIds.has(id)) {
          scene.remove(val.group);
          enemyMeshes.delete(id);
        }
      });

      networkTickTimer += dt;
      if (networkTickTimer >= 0.05 && !currentlyDead) {
        networkTickTimer = 0;
        onBroadcastMove({
          x: Number(s.pos.x.toFixed(2)),
          y: Number(s.pos.y.toFixed(2)),
          z: Number(s.pos.z.toFixed(2)),
          yaw: Number(s.yaw.toFixed(3)),
        });
      }

      renderer.render(scene, camera);
    };

    animId = requestAnimationFrame(animate);

    return () => {
      cancelAnimationFrame(animId);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mousedown', onMouseDown);
      window.removeEventListener('mouseup', onMouseUp);
      document.removeEventListener('pointerlockchange', onPointerLockChange);
      window.removeEventListener('resize', onResize);
      floorTex.dispose();
      wallTex.dispose();
      crateTex.dispose();
      renderer.dispose();
      if (container.contains(renderer.domElement)) {
        container.removeChild(renderer.domElement);
      }
    };
  }, [highQuality, isMobile, localPlayer.id, onBroadcastHit, onBroadcastMove, onSyncLocalVitals, triggerReload]);

  const requestLock = () => {
    if (!isMobile && mountRef.current?.firstChild) {
      (mountRef.current.firstChild as HTMLElement).requestPointerLock?.();
    }
  };

  // Cảm ứng đa chạm Mobile: Cho phép ngón bấm nút BẮN cũng có thể kéo để xoay tâm ngắm
  const leftTouchId = useRef<number | null>(null);
  const leftOrigin = useRef({ x: 0, y: 0 });
  const rightTouchId = useRef<number | null>(null);
  const rightLast = useRef({ x: 0, y: 0 });
  const [joyKnob, setJoyKnob] = useState({ x: 0, y: 0 });

  const handleTouchStart = (e: React.TouchEvent) => {
    for (let i = 0; i < e.changedTouches.length; i++) {
      const t = e.changedTouches[i];
      if (t.clientX < window.innerWidth * 0.45 && leftTouchId.current === null) {
        leftTouchId.current = t.identifier;
        leftOrigin.current = { x: t.clientX, y: t.clientY };
      } else if (t.clientX >= window.innerWidth * 0.45 && rightTouchId.current === null) {
        rightTouchId.current = t.identifier;
        rightLast.current = { x: t.clientX, y: t.clientY };
      }
    }
  };

  const handleTouchMove = (e: React.TouchEvent) => {
    for (let i = 0; i < e.changedTouches.length; i++) {
      const t = e.changedTouches[i];
      if (t.identifier === leftTouchId.current) {
        const maxRadius = 42;
        const dx = THREE.MathUtils.clamp(t.clientX - leftOrigin.current.x, -maxRadius, maxRadius);
        const dy = THREE.MathUtils.clamp(t.clientY - leftOrigin.current.y, -maxRadius, maxRadius);
        setJoyKnob({ x: dx, y: dy });
        stateRef.current.joyMove = { x: dx / maxRadius, y: dy / maxRadius };
      } else if (t.identifier === rightTouchId.current) {
        const dx = t.clientX - rightLast.current.x;
        const dy = t.clientY - rightLast.current.y;
        rightLast.current = { x: t.clientX, y: t.clientY };
        stateRef.current.yaw -= dx * 0.0055;
        stateRef.current.pitch = THREE.MathUtils.clamp(
          stateRef.current.pitch - dy * 0.0045,
          -Math.PI / 2.2,
          Math.PI / 2.2
        );
      }
    }
  };

  const handleTouchEnd = (e: React.TouchEvent) => {
    for (let i = 0; i < e.changedTouches.length; i++) {
      const t = e.changedTouches[i];
      if (t.identifier === leftTouchId.current) {
        leftTouchId.current = null;
        setJoyKnob({ x: 0, y: 0 });
        stateRef.current.joyMove = { x: 0, y: 0 };
      } else if (t.identifier === rightTouchId.current) {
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
      className="relative w-full h-screen overflow-hidden bg-slate-950 select-none touch-none font-sans"
      onTouchStart={isMobile ? handleTouchStart : undefined}
      onTouchMove={isMobile ? handleTouchMove : undefined}
      onTouchEnd={isMobile ? handleTouchEnd : undefined}
    >
      <div ref={mountRef} onClick={requestLock} className="w-full h-full cursor-crosshair" />

      {damageFlash && (
        <div className="pointer-events-none fixed inset-0 border-[14px] border-rose-600/50 bg-rose-600/10 transition-opacity" />
      )}

      {!isDead && (
        <div className="pointer-events-none fixed inset-0 flex items-center justify-center">
          <div className="relative flex items-center justify-center">
            <div className="w-1.5 h-1.5 rounded-full bg-emerald-400 shadow-[0_0_4px_#000]" />
            <div className="absolute -top-3 w-0.5 h-2 bg-white/80" />
            <div className="absolute -bottom-3 w-0.5 h-2 bg-white/80" />
            <div className="absolute -left-3 h-0.5 w-2 bg-white/80" />
            <div className="absolute -right-3 h-0.5 w-2 bg-white/80" />
            {hitMarker !== 'none' && (
              <Crosshair
                className={`absolute w-7 h-7 transition-transform scale-110 ${
                  hitMarker === 'head' ? 'text-amber-400' : 'text-rose-500'
                }`}
              />
            )}
          </div>
        </div>
      )}

      {/* Thanh thông tin trên cùng */}
      <div className="fixed top-3 inset-x-3 flex items-start justify-between pointer-events-none">
        <div className="flex flex-col gap-2">
          <div className="flex items-center gap-2 bg-slate-900/85 backdrop-blur-md border border-slate-700/70 px-3 py-1.5 rounded-xl text-white text-xs sm:text-sm">
            <span className="font-mono font-bold text-amber-400">{formatTime(timeLeft)}</span>
            <span className="text-slate-600">|</span>
            <span>
              Hạ gục: <strong className="text-emerald-400">{kills}</strong>/{GAME_CONFIG.TARGET_KILLS}
            </span>
            <span className="text-slate-600">|</span>
            <span className="font-mono text-xs text-sky-400">{fps} FPS</span>
          </div>

          <div className="flex flex-col gap-1">
            {killFeed.map((ev) => (
              <div
                key={ev.id}
                className="bg-slate-900/80 border border-slate-800 px-2.5 py-1 rounded-lg text-[11px] text-slate-200 w-fit"
              >
                <strong className="text-emerald-400">{ev.killerName}</strong>{' '}
                {ev.isHeadshot ? 'bắn gục (Headshot)' : 'hạ gục'}{' '}
                <strong className="text-rose-400">{ev.victimName}</strong>
              </div>
            ))}
          </div>
        </div>

        <div className="flex items-center gap-2 pointer-events-auto">
          <button
            onClick={() => setHighQuality((v) => !v)}
            className="flex items-center gap-1.5 bg-slate-900/85 hover:bg-slate-800 border border-slate-700 text-slate-200 px-2.5 py-1.5 rounded-xl text-xs font-medium"
          >
            <Sparkles className="w-3.5 h-3.5 text-amber-400" />
            {highQuality ? 'Đẹp' : 'Mượt'}
          </button>

          <button
            onClick={() => setIsMobile((v) => !v)}
            title="Chuyển điều khiển PC / Cảm ứng"
            className="bg-slate-900/85 hover:bg-slate-800 border border-slate-700 text-slate-200 p-1.5 rounded-xl"
          >
            {isMobile ? (
              <Smartphone className="w-4 h-4 text-sky-400" />
            ) : (
              <Monitor className="w-4 h-4 text-emerald-400" />
            )}
          </button>

          <button
            onClick={onLeaveRoom}
            className="flex items-center gap-1 bg-rose-600/90 hover:bg-rose-500 text-white px-2.5 py-1.5 rounded-xl text-xs font-semibold"
          >
            <LogOut className="w-3.5 h-3.5" />
            Thoát
          </button>
        </div>
      </div>

      {/* Góc dưới trái: Máu & Giáp */}
      <div className="fixed bottom-4 left-4 pointer-events-none flex flex-col gap-1.5">
        {speedBoostTimer > 0 && (
          <div className="inline-flex items-center gap-1 bg-amber-500/20 border border-amber-400/50 text-amber-300 px-2.5 py-0.5 rounded-lg text-xs font-semibold w-fit">
            <Zap className="w-3.5 h-3.5" /> Tăng tốc ({speedBoostTimer}s)
          </div>
        )}

        <div className="bg-slate-900/85 backdrop-blur-md border border-slate-700/70 p-2.5 rounded-2xl w-44 sm:w-52 space-y-2">
          {shield > 0 && (
            <div className="space-y-1">
              <div className="flex justify-between text-xs font-bold text-sky-400">
                <span className="flex items-center gap-1">
                  <Shield className="w-3.5 h-3.5" /> GIÁP
                </span>
                <span>{shield}</span>
              </div>
              <div className="h-1.5 bg-slate-800 rounded-full overflow-hidden">
                <div
                  className="h-full bg-sky-400 transition-all duration-150"
                  style={{ width: `${(shield / GAME_CONFIG.MAX_SHIELD) * 100}%` }}
                />
              </div>
            </div>
          )}

          <div className="space-y-1">
            <div className="flex justify-between text-xs sm:text-sm font-bold text-white">
              <span className="flex items-center gap-1 text-emerald-400">
                <Heart className="w-4 h-4 fill-emerald-400" /> MÁU
              </span>
              <span>{hp}</span>
            </div>
            <div className="h-2.5 bg-slate-800 rounded-full overflow-hidden">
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
        <div className="fixed bottom-4 right-4 pointer-events-none bg-slate-900/85 backdrop-blur-md border border-slate-700/70 px-4 py-2.5 rounded-2xl text-right">
          <div className="text-[11px] uppercase tracking-wider text-slate-400 font-semibold">
            {isReloading ? 'Đang thay đạn...' : 'Súng trường'}
          </div>
          <div className="text-2xl font-mono font-extrabold text-white">
            <span className={ammo <= 7 ? 'text-rose-400' : 'text-white'}>{ammo}</span>
            <span className="text-sm text-slate-400"> / {GAME_CONFIG.WEAPON.MAG_SIZE}</span>
          </div>
        </div>
      )}

      {/* Bộ điều khiển cảm ứng Mobile */}
      {isMobile && !isDead && (
        <>
          <div className="fixed bottom-24 left-8 w-24 h-24 rounded-full border-2 border-white/20 bg-white/5 pointer-events-none flex items-center justify-center">
            <div
              className="w-10 h-10 rounded-full bg-white/40 backdrop-blur-sm transition-transform duration-75"
              style={{ transform: `translate(${joyKnob.x}px, ${joyKnob.y}px)` }}
            />
          </div>

          <div className="fixed bottom-6 right-5 flex flex-col items-end gap-3 pointer-events-auto">
            <div className="flex items-center gap-3">
              <button
                onTouchStart={(e) => {
                  e.stopPropagation();
                  triggerReload();
                }}
                className="w-12 h-12 rounded-full bg-slate-800/85 border border-slate-600 text-white flex flex-col items-center justify-center active:scale-95"
              >
                <RotateCw className={`w-4 h-4 ${isReloading ? 'animate-spin text-amber-400' : ''}`} />
                <span className="text-[10px] font-mono">{ammo}</span>
              </button>

              <button
                onTouchStart={(e) => {
                  e.stopPropagation();
                  if (stateRef.current.onGround) {
                    stateRef.current.vel.y = GAME_CONFIG.JUMP_FORCE;
                    stateRef.current.onGround = false;
                  }
                }}
                className="w-12 h-12 rounded-full bg-slate-800/85 border border-slate-600 text-white text-xs font-bold active:scale-95"
              >
                NHẢY
              </button>
            </div>

            <button
              onTouchStart={(e) => {
                e.stopPropagation();
                stateRef.current.isFiring = true;
                const t = e.changedTouches[0];
                if (t && rightTouchId.current === null) {
                  rightTouchId.current = t.identifier;
                  rightLast.current = { x: t.clientX, y: t.clientY };
                }
              }}
              onTouchEnd={(e) => {
                e.stopPropagation();
                stateRef.current.isFiring = false;
                const t = e.changedTouches[0];
                if (t && t.identifier === rightTouchId.current) {
                  rightTouchId.current = null;
                }
              }}
              className="w-20 h-20 rounded-full bg-rose-600/90 active:bg-rose-500 border-2 border-rose-300/60 shadow-lg text-white font-extrabold text-sm tracking-wide flex items-center justify-center active:scale-95"
            >
              BẮN
            </button>
          </div>
        </>
      )}

      {/* Màn hình chờ hồi sinh 3 giây */}
      {isDead && (
        <div className="fixed inset-0 bg-rose-950/65 backdrop-blur-sm flex items-center justify-center z-30 pointer-events-none">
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
          className="fixed inset-0 bg-slate-950/70 backdrop-blur-sm flex items-center justify-center cursor-pointer z-20"
        >
          <div className="bg-slate-900 border border-slate-700 p-6 rounded-2xl max-w-sm text-center space-y-3 shadow-2xl">
            <div className="text-xs font-mono text-sky-400">MÃ PHÒNG: {roomCode}</div>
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