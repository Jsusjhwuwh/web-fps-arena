'use client';

import { useEffect, useRef, useState, useCallback } from 'react';
import { RealtimeChannel } from '@supabase/supabase-js';
import { supabase, isSupabaseConfigured } from '@/lib/supabase';
import { GAME_CONFIG } from '@/lib/gameConfig';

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
  const [roomCode, setRoomCode] = useState('');
  const [isPublicRoom, setIsPublicRoom] = useState(false);
  const [isSearching, setIsSearching] = useState(false);
  const [isConnecting, setIsConnecting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const [players, setPlayers] = useState<Record<string, PlayerState>>({});
  const [killFeed, setKillFeed] = useState<KillEvent[]>([]);
  const [incomingDamageTick, setIncomingDamageTick] = useState(0);

  const roomChannelRef = useRef<RealtimeChannel | null>(null);
  const lobbyChannelRef = useRef<RealtimeChannel | null>(null);
  const lastSentPosRef = useRef({ x: 0, y: 0, z: 0, yaw: 0 });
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
    setPlayers({});
    setKillFeed([]);
    setRoomCode('');
    setIsPublicRoom(false);
    setIsSearching(false);
    setIsConnecting(false);
    setScreen('lobby');
  }, []);

  const connectToRoom = useCallback(
    async (code: string, isPublic: boolean, autoStart = false) => {
      if (!localPlayer) return;

      if (!isSupabaseConfigured) {
        setErrorMsg(
          'Chưa nhận được key Supabase trong .env.local. Hãy kiểm tra lại file và khởi động lại npm run dev.'
        );
        return;
      }

      await leaveRoom();

      const cleanCode = code.toUpperCase().trim();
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

        setPlayers((prev) => {
          const next: Record<string, PlayerState> = {};
          activeIds.forEach((id) => {
            const pInfo = state[id]?.[0];
            if (pInfo) {
              next[id] = prev[id] ? { ...prev[id], name: pInfo.name } : { ...pInfo };
            }
          });
          return next;
        });
      });

      channel.on('broadcast', { event: 'm' }, ({ payload }) => {
        const { id, x, y, z, r } = payload as {
          id: string;
          x: number;
          y: number;
          z: number;
          r: number;
        };
        setPlayers((prev) => {
          if (!prev[id]) return prev;
          return {
            ...prev,
            [id]: { ...prev[id], x, y, z, yaw: r },
          };
        });
      });

      channel.on('broadcast', { event: 'hit' }, ({ payload }) => {
        const { targetId, attackerId, attackerName, damage, isHeadshot } = payload as {
          targetId: string;
          attackerId: string;
          attackerName: string;
          damage: number;
          isHeadshot: boolean;
        };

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

      channel.on('broadcast', { event: 'kill' }, ({ payload }) => {
        const { killerId, killerName, victimName, isHeadshot } = payload as {
          killerId: string;
          killerName: string;
          victimName: string;
          isHeadshot: boolean;
        };

        pushKillEvent(killerName, victimName, isHeadshot);

        setPlayers((prev) => {
          const killer = prev[killerId];
          if (!killer) return prev;
          const newKills = killer.kills + 1;
          if (newKills >= GAME_CONFIG.TARGET_KILLS) {
            setScreen('ended');
          }
          return {
            ...prev,
            [killerId]: { ...killer, kills: newKills },
          };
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
    (pos: { x: number; y: number; z: number; yaw: number }) => {
      if (!roomChannelRef.current || !localPlayer) return;
      const last = lastSentPosRef.current;
      const moved =
        Math.abs(pos.x - last.x) > 0.02 ||
        Math.abs(pos.y - last.y) > 0.02 ||
        Math.abs(pos.z - last.z) > 0.02 ||
        Math.abs(pos.yaw - last.yaw) > 0.015;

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
        },
      });
    },
    [localPlayer]
  );

  const broadcastHit = useCallback(
    (targetId: string, damage: number, isHeadshot: boolean) => {
      if (!roomChannelRef.current || !localPlayer) return;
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
    [localPlayer]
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
    roomCode,
    isPublicRoom,
    isSearching,
    isConnecting,
    errorMsg,
    players,
    playerList,
    isHost,
    killFeed,
    incomingDamageTick,
    quickMatch,
    createPrivateRoom: () => connectToRoom(generateRoomCode(), false, false),
    joinRoomByCode: (code: string) => connectToRoom(code, false, false),
    startMatch,
    leaveRoom,
    broadcastMove,
    broadcastHit,
    syncLocalVitals,
  };
}