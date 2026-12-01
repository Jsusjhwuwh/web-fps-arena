'use client';

import { useEffect, useRef, useState, useCallback } from 'react';
import { RealtimeChannel } from '@supabase/supabase-js';
import { supabase } from '@/lib/supabase';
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
  const [errorMsg, setErrorMsg] = useState('');

  const [players, setPlayers] = useState<Record<string, PlayerState>>({});
  const [killFeed, setKillFeed] = useState<KillEvent[]>([]);
  const [incomingDamageTick, setIncomingDamageTick] = useState(0);

  const roomChannelRef = useRef<RealtimeChannel | null>(null);
  const lobbyChannelRef = useRef<RealtimeChannel | null>(null);
  const lastSentPosRef = useRef({ x: 0, y: 0, z: 0, yaw: 0 });
  const localStateRef = useRef<PlayerState | null>(null);

  // Khởi tạo người chơi ẩn danh khi mở trang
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

  // Dọn dẹp kênh kết nối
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
    setScreen('lobby');
  }, []);

  // Kết nối vào một phòng cụ thể theo mã
  const connectToRoom = useCallback(
    async (code: string, isPublic: boolean, autoStart = false) => {
      if (!localPlayer) return;
      await leaveRoom();

      const cleanCode = code.toUpperCase().trim();
      setRoomCode(cleanCode);
      setIsPublicRoom(isPublic);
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

      // 1. Đồng bộ danh sách người vào/ra phòng
      channel.on('presence', { event: 'sync' }, () => {
        const state = channel.presenceState<PlayerState>();
        const activeIds = Object.keys(state);

        setPlayers((prev) => {
          const next: Record<string, PlayerState> = {};
          activeIds.forEach((id) => {
            const pInfo = state[id]?.[0];
            if (pInfo) {
              next[id] = prev[id]
                ? { ...prev[id], name: pInfo.name }
                : { ...pInfo };
            }
          });
          return next;
        });
      });

      // 2. Nhận vị trí đối thủ (gói tin siêu nhẹ)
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

      // 3. Nhận sát thương khi bị đối thủ bắn trúng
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

        // Trừ giáp trước, máu sau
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

          // Thông báo hạ gục cho cả phòng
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

          setKillFeed((prev) => [
            {
              id: crypto.randomUUID(),
              killerName: attackerName,
              victimName: localPlayer.name,
              isHeadshot,
            },
            ...prev.slice(0, 3),
          ]);

          // Hồi sinh sau 3 giây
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

      // 4. Cập nhật điểm hạ gục & bảng thông báo
      channel.on('broadcast', { event: 'kill' }, ({ payload }) => {
        const { killerId, killerName, victimName, isHeadshot } = payload as {
          killerId: string;
          killerName: string;
          victimName: string;
          isHeadshot: boolean;
        };

        setKillFeed((prev) => [
          {
            id: crypto.randomUUID(),
            killerName,
            victimName,
            isHeadshot,
          },
          ...prev.slice(0, 3),
        ]);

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

      // 5. Nhận lệnh bắt đầu trận từ chủ phòng
      channel.on('broadcast', { event: 'start' }, () => {
        setScreen('playing');
      });

      await channel.subscribe(async (status) => {
        if (status === 'SUBSCRIBED') {
          await channel.track(initialSelf);
          setPlayers({ [localPlayer.id]: initialSelf });
          setScreen(autoStart ? 'playing' : 'waiting');

          // Nếu là phòng công khai, phát tín hiệu lên sảnh chờ chung
          if (isPublic) {
            const lobbyCh = supabase.channel('lobby:public', {
              config: { presence: { key: cleanCode } },
            });
            await lobbyCh.subscribe(async (st) => {
              if (st === 'SUBSCRIBED') {
                await lobbyCh.track({
                  roomCode: cleanCode,
                  createdAt: Date.now(),
                });
              }
            });
            lobbyChannelRef.current = lobbyCh;
          }
        }
      });

      roomChannelRef.current = channel;
    },
    [leaveRoom, localPlayer]
  );

  // Ghép trận tự động (Tìm phòng công khai đang mở hoặc tạo mới)
  const quickMatch = useCallback(async () => {
    if (!localPlayer) return;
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

    await scanChannel.subscribe();

    // Sau 1.2 giây nếu chưa có phòng nào thì tự tạo phòng công khai và vào trận ngay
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

  // Chủ phòng bấm bắt đầu trận
  const startMatch = useCallback(() => {
    if (!roomChannelRef.current) return;
    roomChannelRef.current.send({
      type: 'broadcast',
      event: 'start',
      payload: {},
    });
    setScreen('playing');
  }, []);

  // Gửi vị trí (chỉ gửi khi thay đổi đáng kể để tối ưu mạng)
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

  // Gửi sự kiện bắn trúng địch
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

  // Cập nhật máu/giáp cục bộ khi nhặt vật phẩm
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