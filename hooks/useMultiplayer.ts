'use client';

import { useEffect, useRef, useState, useCallback } from 'react';
import { RealtimeChannel } from '@supabase/supabase-js';
import { supabase, isSupabaseConfigured } from '@/lib/supabase';
import { GAME_CONFIG } from '@/lib/gameConfig';

export type AiDifficulty = 'easy' | 'medium' | 'hard';
export type GameMode = 'multiplayer' | 'ai';

export interface PlayerState {
  id: string;
  name: string;
  x: number;
  y: number;
  z: number;
  yaw: number;
  hp: number;
  shield: number;
  kills: number;
  deaths: number;
  isDead: boolean;
  joinedAt: number;
  isBot?: boolean;
}

export interface RemoteMovement {
  x: number;
  y: number;
  z: number;
  yaw: number;
  vx: number;
  vz: number;
  updatedAt: number;
}

export interface KillEvent {
  id: string;
  killerName: string;
  victimName: string;
  isHeadshot: boolean;
}

function generateRoomCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 5; i++) {
    code += chars[Math.floor(Math.random() * chars.length)];
  }
  return code;
}

export function useMultiplayer() {
  const [localPlayer, setLocalPlayer] = useState<{ id: string; name: string } | null>(null);
  const [screen, setScreen] = useState<'lobby' | 'waiting' | 'playing' | 'ended'>('lobby');
  const [gameMode, setGameMode] = useState<GameMode>('multiplayer');
  const [aiDifficulty, setAiDifficulty] = useState<AiDifficulty>('medium');
  const [roomCode, setRoomCode] = useState('');
  const [isPublicRoom, setIsPublicRoom] = useState(false);
  const [isSearching, setIsSearching] = useState(false);
  const [isConnecting, setIsConnecting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const [players, setPlayers] = useState<Record<string, PlayerState>>({});
  const [killFeed, setKillFeed] = useState<KillEvent[]>([]);
  const [incomingDamageTick, setIncomingDamageTick] = useState(0);

  const remoteMovementsRef = useRef<Record<string, RemoteMovement>>({});
  const roomChannelRef = useRef<RealtimeChannel | null>(null);
  const lobbyChannelRef = useRef<RealtimeChannel | null>(null);
  const lastSentPosRef = useRef({ x: 0, y: 0, z: 0, yaw: 0, vx: 0, vz: 0 });
  const localStateRef = useRef<PlayerState | null>(null);
  const didCheckUrlRef = useRef(false);

  const pushKillEvent = useCallback((killerName: string, victimName: string, isHeadshot: boolean) => {
    const id = crypto.randomUUID();
    setKillFeed((prev) => [{ id, killerName, victimName, isHeadshot }, ...prev.slice(0, 3)]);
    setTimeout(() => {
      setKillFeed((prev) => prev.filter((item) => item.id !== id));
    }, 3500);
  }, []);

  useEffect(() => {
    let savedId = sessionStorage.getItem('fps_player_id');
    let savedName = sessionStorage.getItem('fps_player_name');
    if (!savedId) {
      savedId = crypto.randomUUID();
      sessionStorage.setItem('fps_player_id', savedId);
    }
    if (!savedName) {
      savedName = `ChiếnBinh_${Math.floor(100 + Math.random() * 900)}`;
      sessionStorage.setItem('fps_player_name', savedName);
    }
    setLocalPlayer({ id: savedId, name: savedName });
  }, []);

  const updatePlayerName = (newName: string) => {
    if (!localPlayer) return;
    const clean = newName.trim().slice(0, 16) || localPlayer.name;
    sessionStorage.setItem('fps_player_name', clean);
    setLocalPlayer({ ...localPlayer, name: clean });

    if (localStateRef.current) {
      localStateRef.current.name = clean;
      if (roomChannelRef.current) {
        roomChannelRef.current.track(localStateRef.current);
      }
    }
  };

  const leaveRoom = useCallback(async () => {
    if (roomChannelRef.current) {
      await supabase.removeChannel(roomChannelRef.current);
      roomChannelRef.current = null;
    }
    if (lobbyChannelRef.current) {
      await supabase.removeChannel(lobbyChannelRef.current);
      lobbyChannelRef.current = null;
    }
    remoteMovementsRef.current = {};
    setPlayers({});
    setKillFeed([]);
    setRoomCode('');
    setIsPublicRoom(false);
    setIsSearching(false);
    setIsConnecting(false);
    setGameMode('multiplayer');
    setScreen('lobby');
  }, []);

  // Chế độ đấu với AI (3 mức: Dễ / Trung bình / Khó)
  const startAiMatch = useCallback(
    async (difficulty: AiDifficulty) => {
      if (!localPlayer) return;
      await leaveRoom();

      setGameMode('ai');
      setAiDifficulty(difficulty);
      setRoomCode(`AI-${difficulty.toUpperCase()}`);
      setErrorMsg('');

      const now = Date.now();
      const selfState: PlayerState = {
        id: localPlayer.id,
        name: localPlayer.name,
        x: 0,
        y: GAME_CONFIG.PLAYER_HEIGHT,
        z: 0,
        yaw: 0,
        hp: GAME_CONFIG.MAX_HP,
        shield: 0,
        kills: 0,
        deaths: 0,
        isDead: false,
        joinedAt: now,
      };
      localStateRef.current = selfState;

      const diffLabel =
        difficulty === 'easy' ? 'Dễ' : difficulty === 'medium' ? 'TB' : 'Khó';

      const bots: Record<string, PlayerState> = {
        'bot-alpha': {
          id: 'bot-alpha',
          name: `AI Alpha [${diffLabel}]`,
          x: 12,
          y: GAME_CONFIG.PLAYER_HEIGHT,
          z: -12,
          yaw: 0,
          hp: GAME_CONFIG.MAX_HP,
          shield: difficulty === 'hard' ? 25 : 0,
          kills: 0,
          deaths: 0,
          isDead: false,
          joinedAt: now + 1,
          isBot: true,
        },
        'bot-bravo': {
          id: 'bot-bravo',
          name: `AI Bravo [${diffLabel}]`,
          x: -12,
          y: GAME_CONFIG.PLAYER_HEIGHT,
          z: 12,
          yaw: 0,
          hp: GAME_CONFIG.MAX_HP,
          shield: difficulty === 'hard' ? 25 : 0,
          kills: 0,
          deaths: 0,
          isDead: false,
          joinedAt: now + 2,
          isBot: true,
        },
      };

      setPlayers({
        [localPlayer.id]: selfState,
        ...bots,
      });
      setScreen('playing');
    },
    [leaveRoom, localPlayer]
  );

  const connectToRoom = useCallback(
    async (code: string, isPublic: boolean, autoStart = false) => {
      if (!localPlayer) return;

      if (!isSupabaseConfigured) {
        setErrorMsg(
          'Chưa nhận được key Supabase trong .env.local. Hãy kiểm tra lại biến môi trường.'
        );
        return;
      }

      await leaveRoom();

      const cleanCode = code.toUpperCase().trim();
      setGameMode('multiplayer');
      setRoomCode(cleanCode);
      setIsPublicRoom(isPublic);
      setIsConnecting(true);
      setErrorMsg('');

      const initialSelf: PlayerState = {
        id: localPlayer.id,
        name: localPlayer.name,
        x: 0,
        y: GAME_CONFIG.PLAYER_HEIGHT,
        z: 0,
        yaw: 0,
        hp: GAME_CONFIG.MAX_HP,
        shield: 0,
        kills: 0,
        deaths: 0,
        isDead: false,
        joinedAt: Date.now(),
      };
      localStateRef.current = initialSelf;

      const channel = supabase.channel(`room:${cleanCode}`, {
        config: { presence: { key: localPlayer.id } },
      });

      channel.on('presence', { event: 'sync' }, () => {
        const state = channel.presenceState<PlayerState>();
        const activeIds = Object.keys(state);

        if (activeIds.length > GAME_CONFIG.MAX_PLAYERS) {
          const sorted = activeIds
            .map((id) => state[id]?.[0])
            .filter(Boolean)
            .sort((a, b) => a.joinedAt - b.joinedAt);
          const myIndex = sorted.findIndex((p) => p.id === localPlayer.id);
          if (myIndex >= GAME_CONFIG.MAX_PLAYERS) {
            leaveRoom();
            setErrorMsg('Phòng này đã đủ 4/4 người chơi!');
            return;
          }
        }

        Object.keys(remoteMovementsRef.current).forEach((id) => {
          if (!activeIds.includes(id)) {
            delete remoteMovementsRef.current[id];
          }
        });

        setPlayers((prev) => {
          const next: Record<string, PlayerState> = {};
          activeIds.forEach((id) => {
            const pInfo = state[id]?.[0];
            if (pInfo) {
              next[id] = prev[id] ? { ...prev[id], name: pInfo.name } : { ...pInfo };
              if (!remoteMovementsRef.current[id] && id !== localPlayer.id) {
                remoteMovementsRef.current[id] = {
                  x: pInfo.x,
                  y: pInfo.y,
                  z: pInfo.z,
                  yaw: pInfo.yaw,
                  vx: 0,
                  vz: 0,
                  updatedAt: performance.now(),
                };
              }
            }
          });
          return next;
        });
      });

      channel.on('broadcast', { event: 'm' }, ({ payload }) => {
        const { id, x, y, z, r, vx, vz } = payload as {
          id: string;
          x: number;
          y: number;
          z: number;
          r: number;
          vx?: number;
          vz?: number;
        };
        if (id === localPlayer.id) return;
        remoteMovementsRef.current[id] = {
          x,
          y,
          z,
          yaw: r,
          vx: vx ?? 0,
          vz: vz ?? 0,
          updatedAt: performance.now(),
        };
      });

      channel.on('broadcast', { event: 'hit' }, ({ payload }) => {
        const { targetId, attackerId, attackerName, damage, isHeadshot } = payload as {
          targetId: string;
          attackerId: string;
          attackerName: string;
          damage: number;
          isHeadshot: boolean;
        };

        setPlayers((prev) => {
          const target = prev[targetId];
          if (!target || target.isDead) return prev;
          let rem = damage;
          let nextShield = target.shield;
          if (nextShield > 0) {
            const abs = Math.min(nextShield, rem);
            nextShield -= abs;
            rem -= abs;
          }
          const nextHp = Math.max(0, target.hp - rem);
          return {
            ...prev,
            [targetId]: { ...target, hp: nextHp, shield: nextShield },
          };
        });

        if (targetId !== localPlayer.id || !localStateRef.current) return;
        const self = localStateRef.current;
        if (self.isDead) return;

        setIncomingDamageTick((t) => t + 1);

        let remainingDmg = damage;
        if (self.shield > 0) {
          const absorbed = Math.min(self.shield, remainingDmg);
          self.shield -= absorbed;
          remainingDmg -= absorbed;
        }
        self.hp = Math.max(0, self.hp - remainingDmg);

        if (self.hp === 0) {
          self.isDead = true;
          self.deaths += 1;

          channel.send({
            type: 'broadcast',
            event: 'kill',
            payload: {
              killerId: attackerId,
              killerName: attackerName,
              victimId: localPlayer.id,
              victimName: localPlayer.name,
              isHeadshot,
            },
          });

          pushKillEvent(attackerName, localPlayer.name, isHeadshot);

          setTimeout(() => {
            if (!localStateRef.current) return;
            localStateRef.current.hp = GAME_CONFIG.MAX_HP;
            localStateRef.current.shield = 0;
            localStateRef.current.isDead = false;
            channel.send({
              type: 'broadcast',
              event: 'respawn',
              payload: { id: localPlayer.id },
            });
            setPlayers((prev) => ({
              ...prev,
              [localPlayer.id]: { ...localStateRef.current! },
            }));
          }, GAME_CONFIG.RESPAWN_TIME * 1000);
        }

        setPlayers((prev) => ({
          ...prev,
          [localPlayer.id]: { ...self },
        }));
      });

      channel.on('broadcast', { event: 'respawn' }, ({ payload }) => {
        const { id } = payload as { id: string };
        setPlayers((prev) => {
          if (!prev[id]) return prev;
          return {
            ...prev,
            [id]: { ...prev[id], hp: GAME_CONFIG.MAX_HP, shield: 0, isDead: false },
          };
        });
      });

      channel.on('broadcast', { event: 'kill' }, ({ payload }) => {
        const { killerId, killerName, victimId, victimName, isHeadshot } = payload as {
          killerId: string;
          killerName: string;
          victimId: string;
          victimName: string;
          isHeadshot: boolean;
        };

        pushKillEvent(killerName, victimName, isHeadshot);

        setPlayers((prev) => {
          const next = { ...prev };
          if (next[victimId]) {
            next[victimId] = { ...next[victimId], hp: 0, isDead: true };
          }
          const killer = next[killerId];
          if (killer) {
            const newKills = killer.kills + 1;
            if (newKills >= GAME_CONFIG.TARGET_KILLS) {
              setScreen('ended');
            }
            next[killerId] = { ...killer, kills: newKills };
          }
          return next;
        });
      });

      channel.on('broadcast', { event: 'start' }, () => {
        setScreen('playing');
      });

      channel.subscribe(async (status) => {
        if (status === 'SUBSCRIBED') {
          setIsConnecting(false);
          await channel.track(initialSelf);
          setPlayers({ [localPlayer.id]: initialSelf });
          setScreen(autoStart ? 'playing' : 'waiting');

          if (isPublic) {
            const lobbyCh = supabase.channel('lobby:public', {
              config: { presence: { key: cleanCode } },
            });
            lobbyCh.subscribe(async (st) => {
              if (st === 'SUBSCRIBED') {
                await lobbyCh.track({
                  roomCode: cleanCode,
                  createdAt: Date.now(),
                });
              }
            });
            lobbyChannelRef.current = lobbyCh;
          }
        } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
          setIsConnecting(false);
          setErrorMsg(
            'Không kết nối được máy chủ Supabase. Kiểm tra lại Project URL / Anon Key.'
          );
        }
      });

      roomChannelRef.current = channel;
    },
    [leaveRoom, localPlayer, pushKillEvent]
  );

  useEffect(() => {
    if (!localPlayer || didCheckUrlRef.current) return;
    didCheckUrlRef.current = true;
    const params = new URLSearchParams(window.location.search);
    const inviteCode = params.get('room');
    if (inviteCode && inviteCode.trim().length >= 4) {
      window.history.replaceState({}, '', window.location.pathname);
      connectToRoom(inviteCode, false, false);
    }
  }, [connectToRoom, localPlayer]);

  const quickMatch = useCallback(async () => {
    if (!localPlayer) return;
    if (!isSupabaseConfigured) {
      setErrorMsg('Chưa nhận được key Supabase trong .env.local.');
      return;
    }

    setIsSearching(true);
    setErrorMsg('');

    const scanChannel = supabase.channel('lobby:public');
    let joined = false;

    scanChannel.on('presence', { event: 'sync' }, async () => {
      if (joined) return;
      const state = scanChannel.presenceState<{ roomCode: string }>();
      const openRooms = Object.values(state)
        .flat()
        .map((r) => r.roomCode)
        .filter(Boolean);

      if (openRooms.length > 0) {
        joined = true;
        await supabase.removeChannel(scanChannel);
        setIsSearching(false);
        await connectToRoom(openRooms[0], false, true);
      }
    });

    scanChannel.subscribe((status) => {
      if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
        joined = true;
        setIsSearching(false);
        setErrorMsg('Lỗi kết nối Supabase. Hãy kiểm tra lại key.');
      }
    });

    setTimeout(async () => {
      if (!joined) {
        joined = true;
        await supabase.removeChannel(scanChannel);
        setIsSearching(false);
        const newCode = generateRoomCode();
        await connectToRoom(newCode, true, true);
      }
    }, 1200);
  }, [connectToRoom, localPlayer]);

  const startMatch = useCallback(() => {
    if (!roomChannelRef.current) return;
    roomChannelRef.current.send({
      type: 'broadcast',
      event: 'start',
      payload: {},
    });
    setScreen('playing');
  }, []);

  const broadcastMove = useCallback(
    (pos: { x: number; y: number; z: number; yaw: number; vx: number; vz: number }) => {
      if (gameMode !== 'multiplayer' || !roomChannelRef.current || !localPlayer) return;
      const last = lastSentPosRef.current;
      const isStopping =
        (Math.abs(last.vx) > 0.1 || Math.abs(last.vz) > 0.1) &&
        Math.abs(pos.vx) < 0.05 &&
        Math.abs(pos.vz) < 0.05;

      const moved =
        isStopping ||
        Math.abs(pos.x - last.x) > 0.015 ||
        Math.abs(pos.y - last.y) > 0.015 ||
        Math.abs(pos.z - last.z) > 0.015 ||
        Math.abs(pos.yaw - last.yaw) > 0.012;

      if (!moved) return;
      lastSentPosRef.current = pos;

      roomChannelRef.current.send({
        type: 'broadcast',
        event: 'm',
        payload: {
          id: localPlayer.id,
          x: pos.x,
          y: pos.y,
          z: pos.z,
          r: pos.yaw,
          vx: pos.vx,
          vz: pos.vz,
        },
      });
    },
    [gameMode, localPlayer]
  );

  // Xử lý sát thương & hạ gục cho cả chế độ nhiều người lẫn chế độ AI
  const broadcastHit = useCallback(
    (targetId: string, damage: number, isHeadshot: boolean) => {
      if (!localPlayer) return;

      if (gameMode === 'ai') {
        const bot = players[targetId];
        if (!bot || bot.isDead) return;

        let rem = damage;
        let nextShield = bot.shield;
        if (nextShield > 0) {
          const abs = Math.min(nextShield, rem);
          nextShield -= abs;
          rem -= abs;
        }
        const nextHp = Math.max(0, bot.hp - rem);

        if (nextHp === 0) {
          pushKillEvent(localPlayer.name, bot.name, isHeadshot);
          setPlayers((prev) => {
            const me = prev[localPlayer.id];
            const nextKills = (me?.kills ?? 0) + 1;
            if (nextKills >= GAME_CONFIG.TARGET_KILLS) {
              setScreen('ended');
            }
            return {
              ...prev,
              [localPlayer.id]: me ? { ...me, kills: nextKills } : prev[localPlayer.id],
              [targetId]: { ...bot, hp: 0, shield: 0, isDead: true, deaths: bot.deaths + 1 },
            };
          });

          setTimeout(() => {
            setPlayers((prev) => {
              const curBot = prev[targetId];
              if (!curBot) return prev;
              return {
                ...prev,
                [targetId]: {
                  ...curBot,
                  hp: GAME_CONFIG.MAX_HP,
                  shield: aiDifficulty === 'hard' ? 25 : 0,
                  isDead: false,
                },
              };
            });
          }, GAME_CONFIG.RESPAWN_TIME * 1000);
        } else {
          setPlayers((prev) => ({
            ...prev,
            [targetId]: { ...bot, hp: nextHp, shield: nextShield },
          }));
        }
        return;
      }

      if (!roomChannelRef.current) return;
      roomChannelRef.current.send({
        type: 'broadcast',
        event: 'hit',
        payload: {
          targetId,
          attackerId: localPlayer.id,
          attackerName: localPlayer.name,
          damage,
          isHeadshot,
        },
      });
    },
    [aiDifficulty, gameMode, localPlayer, players, pushKillEvent]
  );

  // Khi AI bắn trúng người chơi
  const applyAiDamageToLocal = useCallback(
    (botName: string, damage: number, isHeadshot: boolean) => {
      if (!localPlayer || !localStateRef.current) return;
      const self = localStateRef.current;
      if (self.isDead) return;

      setIncomingDamageTick((t) => t + 1);

      let rem = damage;
      if (self.shield > 0) {
        const abs = Math.min(self.shield, rem);
        self.shield -= abs;
        rem -= abs;
      }
      self.hp = Math.max(0, self.hp - rem);

      if (self.hp === 0) {
        self.isDead = true;
        self.deaths += 1;
        pushKillEvent(botName, localPlayer.name, isHeadshot);

        setTimeout(() => {
          if (!localStateRef.current) return;
          localStateRef.current.hp = GAME_CONFIG.MAX_HP;
          localStateRef.current.shield = 0;
          localStateRef.current.isDead = false;
          setPlayers((prev) => ({
            ...prev,
            [localPlayer.id]: { ...localStateRef.current! },
          }));
        }, GAME_CONFIG.RESPAWN_TIME * 1000);
      }

      setPlayers((prev) => ({
        ...prev,
        [localPlayer.id]: { ...self },
      }));
    },
    [localPlayer, pushKillEvent]
  );

  const syncLocalVitals = useCallback(
    (hp: number, shield: number) => {
      if (!localStateRef.current || !localPlayer) return;
      localStateRef.current.hp = hp;
      localStateRef.current.shield = shield;
      setPlayers((prev) => ({
        ...prev,
        [localPlayer.id]: { ...localStateRef.current! },
      }));
    },
    [localPlayer]
  );

  const playerList = Object.values(players).sort((a, b) => a.joinedAt - b.joinedAt);
  const isHost = playerList.length > 0 && playerList[0].id === localPlayer?.id;

  return {
    localPlayer,
    updatePlayerName,
    screen,
    setScreen,
    gameMode,
    aiDifficulty,
    roomCode,
    isPublicRoom,
    isSearching,
    isConnecting,
    errorMsg,
    players,
    remoteMovementsRef,
    playerList,
    isHost,
    killFeed,
    incomingDamageTick,
    quickMatch,
    startAiMatch,
    createPrivateRoom: () => connectToRoom(generateRoomCode(), false, false),
    joinRoomByCode: (code: string) => connectToRoom(code, false, false),
    startMatch,
    leaveRoom,
    broadcastMove,
    broadcastHit,
    applyAiDamageToLocal,
    syncLocalVitals,
  };
}