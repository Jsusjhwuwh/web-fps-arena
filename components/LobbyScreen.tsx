'use client';

import React, { useState } from 'react';
import { PlayerState } from '@/hooks/useMultiplayer';
import { GAME_CONFIG } from '@/lib/gameConfig';
import {
  Crosshair,
  Users,
  Plus,
  KeyRound,
  Play,
  Copy,
  Check,
  Trophy,
  ArrowLeft,
  Loader2,
} from 'lucide-react';

interface LobbyScreenProps {
  screen: 'lobby' | 'waiting' | 'ended';
  localPlayer: { id: string; name: string } | null;
  onUpdateName: (name: string) => void;
  roomCode: string;
  playerList: PlayerState[];
  isHost: boolean;
  isSearching: boolean;
  onQuickMatch: () => void;
  onCreateRoom: () => void;
  onJoinRoom: (code: string) => void;
  onStartMatch: () => void;
  onLeaveRoom: () => void;
}

export default function LobbyScreen({
  screen,
  localPlayer,
  onUpdateName,
  roomCode,
  playerList,
  isHost,
  isSearching,
  onQuickMatch,
  onCreateRoom,
  onJoinRoom,
  onStartMatch,
  onLeaveRoom,
}: LobbyScreenProps) {
  const [joinInput, setJoinInput] = useState('');
  const [copied, setCopied] = useState(false);

  const copyCode = () => {
    navigator.clipboard.writeText(roomCode);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  // Màn hình kết thúc trận (Bảng xếp hạng)
  if (screen === 'ended') {
    const ranked = [...playerList].sort((a, b) => b.kills - a.kills);
    return (
      <div className="min-h-screen bg-slate-950 text-white flex items-center justify-center p-4">
        <div className="w-full max-w-md bg-slate-900 border border-slate-800 rounded-3xl p-6 shadow-2xl space-y-5">
          <div className="text-center space-y-1">
            <Trophy className="w-12 h-12 text-amber-400 mx-auto" />
            <h2 className="text-2xl font-extrabold">Kết thúc trận đấu</h2>
            <p className="text-xs text-slate-400">Phòng {roomCode}</p>
          </div>

          <div className="space-y-2">
            {ranked.map((p, index) => (
              <div
                key={p.id}
                className={`flex items-center justify-between px-4 py-3 rounded-2xl border ${
                  index === 0
                    ? 'bg-amber-500/10 border-amber-500/40'
                    : 'bg-slate-800/60 border-slate-700/60'
                }`}
              >
                <div className="flex items-center gap-3">
                  <span className="font-mono font-bold text-slate-400">#{index + 1}</span>
                  <span className="font-semibold">
                    {p.name} {p.id === localPlayer?.id && '(Bạn)'}
                  </span>
                </div>
                <div className="text-sm font-mono">
                  <span className="text-emerald-400 font-bold">{p.kills}</span> hạ gục &bull;{' '}
                  <span className="text-slate-400">{p.deaths}</span> tử trận
                </div>
              </div>
            ))}
          </div>

          <button
            onClick={onLeaveRoom}
            className="w-full py-3.5 rounded-2xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-sm transition"
          >
            Về sảnh chính
          </button>
        </div>
      </div>
    );
  }

  // Màn hình phòng chờ (Tạo phòng / Vào bằng mã)
  if (screen === 'waiting') {
    return (
      <div className="min-h-screen bg-slate-950 text-white flex items-center justify-center p-4">
        <div className="w-full max-w-md bg-slate-900 border border-slate-800 rounded-3xl p-6 shadow-2xl space-y-5">
          <div className="flex items-center justify-between">
            <button
              onClick={onLeaveRoom}
              className="flex items-center gap-1.5 text-xs text-slate-400 hover:text-white"
            >
              <ArrowLeft className="w-4 h-4" /> Rời phòng
            </button>
            <span className="text-xs text-slate-400">
              {playerList.length}/{GAME_CONFIG.MAX_PLAYERS} người chơi
            </span>
          </div>

          {/* Mã phòng lớn dễ chia sẻ */}
          <div className="bg-slate-950 border border-slate-800 rounded-2xl p-4 text-center space-y-2">
            <div className="text-xs uppercase tracking-wider text-slate-400">Mã phòng mời bạn</div>
            <div className="flex items-center justify-center gap-3">
              <span className="text-3xl font-mono font-black tracking-widest text-sky-400">
                {roomCode}
              </span>
              <button
                onClick={copyCode}
                className="p-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200"
                title="Sao chép mã"
              >
                {copied ? <Check className="w-4 h-4 text-emerald-400" /> : <Copy className="w-4 h-4" />}
              </button>
            </div>
          </div>

          {/* Danh sách người trong phòng */}
          <div className="space-y-2">
            {Array.from({ length: GAME_CONFIG.MAX_PLAYERS }).map((_, idx) => {
              const p = playerList[idx];
              return (
                <div
                  key={idx}
                  className="flex items-center justify-between px-4 py-3 rounded-2xl bg-slate-800/50 border border-slate-700/50"
                >
                  {p ? (
                    <>
                      <span className="font-semibold text-sm">
                        {p.name} {p.id === localPlayer?.id && '(Bạn)'}
                      </span>
                      {idx === 0 && (
                        <span className="text-[11px] bg-sky-500/20 text-sky-300 px-2 py-0.5 rounded-md font-medium">
                          Chủ phòng
                        </span>
                      )}
                    </>
                  ) : (
                    <span className="text-xs text-slate-500 italic">Đang chờ người chơi...</span>
                  )}
                </div>
              );
            })}
          </div>

          {isHost ? (
            <button
              onClick={onStartMatch}
              className="w-full py-3.5 rounded-2xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-extrabold text-sm flex items-center justify-center gap-2 transition"
            >
              <Play className="w-4 h-4 fill-slate-950" /> Bắt đầu trận đấu
            </button>
          ) : (
            <div className="text-center text-xs text-slate-400 py-2">
              Đang chờ chủ phòng bấm bắt đầu...
            </div>
          )}
        </div>
      </div>
    );
  }

  // Sảnh chính
  return (
    <div className="min-h-screen bg-slate-950 text-white flex items-center justify-center p-4">
      <div className="w-full max-w-md bg-slate-900 border border-slate-800 rounded-3xl p-6 shadow-2xl space-y-6">
        {/* Tiêu đề */}
        <div className="text-center space-y-1.5">
          <div className="inline-flex items-center justify-center w-12 h-12 rounded-2xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-400 mb-1">
            <Crosshair className="w-6 h-6" />
          </div>
          <h1 className="text-2xl font-black tracking-tight">ARENA FPS 3D</h1>
          <p className="text-xs text-slate-400">
            Đấu trường 4 người &bull; Ván nhanh 3 phút &bull; Chơi ngay không cần tài khoản
          </p>
        </div>

        {/* Tên hiển thị ẩn danh */}
        <div className="space-y-1.5">
          <label className="text-xs font-medium text-slate-400">Tên hiển thị của bạn</label>
          <input
            type="text"
            value={localPlayer?.name || ''}
            onChange={(e) => onUpdateName(e.target.value)}
            maxLength={16}
            placeholder="Nhập biệt danh..."
            className="w-full px-4 py-3 rounded-2xl bg-slate-950 border border-slate-800 focus:border-sky-500 focus:outline-none text-sm font-semibold"
          />
        </div>

        {/* Nút Ghép trận nhanh */}
        <button
          onClick={onQuickMatch}
          disabled={isSearching || !localPlayer}
          className="w-full py-4 rounded-2xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-60 text-slate-950 font-extrabold text-base flex items-center justify-center gap-2 shadow-lg shadow-emerald-500/20 transition"
        >
          {isSearching ? (
            <>
              <Loader2 className="w-5 h-5 animate-spin" /> Đang tìm phòng trống...
            </>
          ) : (
            <>
              <Users className="w-5 h-5" /> Ghép trận nhanh
            </>
          )}
        </button>

        <div className="relative flex items-center justify-center">
          <div className="border-t border-slate-800 w-full" />
          <span className="bg-slate-900 px-3 text-xs text-slate-500">hoặc chơi cùng bạn bè</span>
          <div className="border-t border-slate-800 w-full" />
        </div>

        {/* Tạo phòng & Nhập mã */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <button
            onClick={onCreateRoom}
            className="py-3 px-4 rounded-2xl bg-slate-800 hover:bg-slate-700 border border-slate-700 font-bold text-sm flex items-center justify-center gap-2 transition"
          >
            <Plus className="w-4 h-4 text-sky-400" /> Tạo phòng có mã
          </button>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (joinInput.trim().length >= 4) onJoinRoom(joinInput);
            }}
            className="flex gap-1.5"
          >
            <input
              type="text"
              value={joinInput}
              onChange={(e) => setJoinInput(e.target.value.toUpperCase())}
              maxLength={6}
              placeholder="MÃ PHÒNG"
              className="w-full px-3 py-3 rounded-2xl bg-slate-950 border border-slate-800 focus:border-sky-500 focus:outline-none text-xs font-mono uppercase text-center tracking-widest"
            />
            <button
              type="submit"
              disabled={joinInput.trim().length < 4}
              className="px-3.5 rounded-2xl bg-sky-500 hover:bg-sky-400 disabled:opacity-40 text-slate-950 font-bold text-xs flex items-center justify-center"
              title="Vào phòng"
            >
              <KeyRound className="w-4 h-4" />
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}