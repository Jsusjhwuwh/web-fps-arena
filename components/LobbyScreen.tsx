'use client';

import React, { useState } from 'react';
import { PlayerState, AiDifficulty } from '@/hooks/useMultiplayer';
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
  Share2,
  AlertCircle,
  Bot,
} from 'lucide-react';

interface LobbyScreenProps {
  screen: 'lobby' | 'waiting' | 'ended';
  localPlayer: { id: string; name: string } | null;
  onUpdateName: (name: string) => void;
  roomCode: string;
  playerList: PlayerState[];
  isHost: boolean;
  isSearching: boolean;
  isConnecting: boolean;
  errorMsg: string;
  onQuickMatch: () => void;
  onStartAiMatch: (difficulty: AiDifficulty) => void;
  onCreateRoom: () => void;
  onJoinRoom: (code: string) => void;
  onStartMatch: () => void;
  onLeaveRoom: () => void;
}

async function lockMobileLandscape() {
  if (typeof window === 'undefined') return;
  const isTouch = 'ontouchstart' in window || navigator.maxTouchPoints > 0;
  if (!isTouch) return;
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
    // Trình duyệt có thể chặn nếu đang khóa xoay dọc
  }
}

export default function LobbyScreen({
  screen,
  localPlayer,
  onUpdateName,
  roomCode,
  playerList,
  isHost,
  isSearching,
  isConnecting,
  errorMsg,
  onQuickMatch,
  onStartAiMatch,
  onCreateRoom,
  onJoinRoom,
  onStartMatch,
  onLeaveRoom,
}: LobbyScreenProps) {
  const [joinInput, setJoinInput] = useState('');
  const [selectedDiff, setSelectedDiff] = useState<AiDifficulty>('medium');
  const [copiedCode, setCopiedCode] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);

  const copyCode = () => {
    navigator.clipboard.writeText(roomCode);
    setCopiedCode(true);
    setTimeout(() => setCopiedCode(false), 1500);
  };

  const copyInviteLink = () => {
    const inviteUrl = `${window.location.origin}/?room=${roomCode}`;
    navigator.clipboard.writeText(inviteUrl);
    setCopiedLink(true);
    setTimeout(() => setCopiedLink(false), 2000);
  };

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

  if (screen === 'waiting') {
    const isLocalhost =
      typeof window !== 'undefined' &&
      (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1');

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

          <div className="bg-slate-950 border border-slate-800 rounded-2xl p-4 text-center space-y-3">
            <div className="text-xs uppercase tracking-wider text-slate-400">Mã phòng của bạn</div>
            <div className="flex items-center justify-center gap-3">
              <span className="text-3xl font-mono font-black tracking-widest text-sky-400">
                {roomCode}
              </span>
              <button
                onClick={copyCode}
                className="p-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200"
                title="Sao chép mã"
              >
                {copiedCode ? (
                  <Check className="w-4 h-4 text-emerald-400" />
                ) : (
                  <Copy className="w-4 h-4" />
                )}
              </button>
            </div>

            <button
              onClick={copyInviteLink}
              className="w-full py-2.5 px-4 rounded-xl bg-sky-500/15 hover:bg-sky-500/25 border border-sky-500/30 text-sky-300 text-xs font-semibold flex items-center justify-center gap-2 transition"
            >
              {copiedLink ? (
                <>
                  <Check className="w-4 h-4 text-emerald-400" /> Đã sao chép link mời!
                </>
              ) : (
                <>
                  <Share2 className="w-4 h-4" /> Sao chép link mời bạn bè
                </>
              )}
            </button>

            {isLocalhost && (
              <p className="text-[11px] text-amber-400/90 leading-relaxed">
                Bạn đang chạy trên localhost. Hãy mở link Vercel để gửi cho bạn bè vào chung.
              </p>
            )}
          </div>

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
              onClick={() => {
                lockMobileLandscape();
                onStartMatch();
              }}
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

  const diffOptions: { key: AiDifficulty; label: string }[] = [
    { key: 'easy', label: 'Dễ' },
    { key: 'medium', label: 'TB' },
    { key: 'hard', label: 'Khó' },
  ];

  return (
    <div className="min-h-screen bg-slate-950 text-white flex items-center justify-center p-4">
      <div className="w-full max-w-md bg-slate-900 border border-slate-800 rounded-3xl p-6 shadow-2xl space-y-4">
        <div className="text-center space-y-1">
          <div className="inline-flex items-center justify-center w-12 h-12 rounded-2xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-400 mb-1">
            <Crosshair className="w-6 h-6" />
          </div>
          <h1 className="text-2xl font-black tracking-tight">ARENA FPS 3D</h1>
          <p className="text-xs text-slate-400">
            Đấu trường 4 người &bull; Ván nhanh 3 phút &bull; Chơi ngay không cần tài khoản
          </p>
        </div>

        {errorMsg && (
          <div className="flex items-start gap-2 bg-rose-500/15 border border-rose-500/40 text-rose-200 px-3.5 py-2.5 rounded-2xl text-xs leading-relaxed">
            <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
            <span>{errorMsg}</span>
          </div>
        )}

        <div className="space-y-1">
          <label className="text-xs font-medium text-slate-400">Tên hiển thị của bạn</label>
          <input
            type="text"
            value={localPlayer?.name || ''}
            onChange={(e) => onUpdateName(e.target.value)}
            maxLength={16}
            placeholder="Nhập biệt danh..."
            className="w-full px-4 py-2.5 rounded-2xl bg-slate-950 border border-slate-800 focus:border-sky-500 focus:outline-none text-sm font-semibold"
          />
        </div>

        <button
          onClick={() => {
            lockMobileLandscape();
            onQuickMatch();
          }}
          disabled={isSearching || isConnecting || !localPlayer}
          className="w-full py-3.5 rounded-2xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-60 text-slate-950 font-extrabold text-sm flex items-center justify-center gap-2 shadow-lg shadow-emerald-500/20 transition"
        >
          {isSearching ? (
            <>
              <Loader2 className="w-5 h-5 animate-spin" /> Đang tìm phòng trống...
            </>
          ) : (
            <>
              <Users className="w-5 h-5" /> Ghép trận nhanh (Online)
            </>
          )}
        </button>

        {/* Chế độ đấu với AI: Dễ / TB / Khó */}
        <div className="bg-slate-950/80 border border-slate-800 rounded-2xl p-3 space-y-2.5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-amber-300 flex items-center gap-1.5">
              <Bot className="w-4 h-4" /> Đấu với AI
            </span>
            <div className="flex items-center gap-1 bg-slate-900 p-1 rounded-xl border border-slate-800">
              {diffOptions.map((opt) => (
                <button
                  key={opt.key}
                  type="button"
                  onClick={() => setSelectedDiff(opt.key)}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition ${
                    selectedDiff === opt.key
                      ? 'bg-amber-400 text-slate-950'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <button
            type="button"
            onClick={() => {
              lockMobileLandscape();
              onStartAiMatch(selectedDiff);
            }}
            disabled={!localPlayer}
            className="w-full py-2.5 rounded-xl bg-amber-500/20 hover:bg-amber-500/30 border border-amber-400/50 text-amber-200 font-bold text-xs flex items-center justify-center gap-1.5 transition"
          >
            <Play className="w-3.5 h-3.5 fill-amber-200" /> Vào đấu AI ({diffOptions.find((d) => d.key === selectedDiff)?.label})
          </button>
        </div>

        <div className="relative flex items-center justify-center">
          <div className="border-t border-slate-800 w-full" />
          <span className="bg-slate-900 px-3 text-xs text-slate-500 whitespace-nowrap">
            hoặc chơi cùng bạn bè
          </span>
          <div className="border-t border-slate-800 w-full" />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <button
            onClick={onCreateRoom}
            disabled={isConnecting || isSearching || !localPlayer}
            className="py-3 px-4 rounded-2xl bg-slate-800 hover:bg-slate-700 disabled:opacity-60 border border-slate-700 font-bold text-sm flex items-center justify-center gap-2 transition"
          >
            {isConnecting ? (
              <Loader2 className="w-4 h-4 animate-spin text-sky-400" />
            ) : (
              <Plus className="w-4 h-4 text-sky-400" />
            )}
            Tạo phòng có mã
          </button>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (joinInput.trim().length >= 4 && !isConnecting) onJoinRoom(joinInput);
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
              disabled={joinInput.trim().length < 4 || isConnecting}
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