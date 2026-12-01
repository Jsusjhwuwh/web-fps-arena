'use client';

import React from 'react';
import { useMultiplayer } from '@/hooks/useMultiplayer';
import LobbyScreen from '@/components/LobbyScreen';
import FpsArena from '@/components/FpsArena';

export default function HomePage() {
  const {
    localPlayer,
    updatePlayerName,
    screen,
    setScreen,
    gameMode,
    aiDifficulty,
    roomCode,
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
    createPrivateRoom,
    joinRoomByCode,
    startMatch,
    leaveRoom,
    broadcastMove,
    broadcastHit,
    applyAiDamageToLocal,
    syncLocalVitals,
  } = useMultiplayer();

  if (screen === 'playing' && localPlayer) {
    return (
      <FpsArena
        roomCode={roomCode}
        gameMode={gameMode}
        aiDifficulty={aiDifficulty}
        localPlayer={localPlayer}
        players={players}
        remoteMovementsRef={remoteMovementsRef}
        killFeed={killFeed}
        incomingDamageTick={incomingDamageTick}
        onBroadcastMove={broadcastMove}
        onBroadcastHit={broadcastHit}
        onApplyAiDamageToLocal={applyAiDamageToLocal}
        onSyncLocalVitals={syncLocalVitals}
        onMatchTimeout={() => setScreen('ended')}
        onLeaveRoom={leaveRoom}
      />
    );
  }

  return (
    <LobbyScreen
      screen={screen === 'playing' ? 'lobby' : screen}
      localPlayer={localPlayer}
      onUpdateName={updatePlayerName}
      roomCode={roomCode}
      playerList={playerList}
      isHost={isHost}
      isSearching={isSearching}
      isConnecting={isConnecting}
      errorMsg={errorMsg}
      onQuickMatch={quickMatch}
      onStartAiMatch={startAiMatch}
      onCreateRoom={createPrivateRoom}
      onJoinRoom={joinRoomByCode}
      onStartMatch={startMatch}
      onLeaveRoom={leaveRoom}
    />
  );
}