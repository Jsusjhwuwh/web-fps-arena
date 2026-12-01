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
    createPrivateRoom,
    joinRoomByCode,
    startMatch,
    leaveRoom,
    broadcastMove,
    broadcastHit,
    syncLocalVitals,
  } = useMultiplayer();

  if (screen === 'playing' && localPlayer) {
    return (
      <FpsArena
        roomCode={roomCode}
        localPlayer={localPlayer}
        players={players}
        remoteMovementsRef={remoteMovementsRef}
        killFeed={killFeed}
        incomingDamageTick={incomingDamageTick}
        onBroadcastMove={broadcastMove}
        onBroadcastHit={broadcastHit}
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
      onCreateRoom={createPrivateRoom}
      onJoinRoom={joinRoomByCode}
      onStartMatch={startMatch}
      onLeaveRoom={leaveRoom}
    />
  );
}