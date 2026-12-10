import { Play, RotateCcw, Trophy, Volume2, VolumeX } from 'lucide-react';
import { OUTFIT_PRESETS } from '../game/constants';
import { HudSnapshot } from '../game/types';

interface LobbyOverlayProps {
  hud: HudSnapshot;
  onSelectOutfit: (id: string) => void;
  onSetFighters: (count: 12 | 20) => void;
  onStartMatch: () => void;
  onResume: () => void;
  onReturnLobby: () => void;
  onToggleMute: () => void;
}

function formatDuration(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${s.toString().padStart(2, '0')}`;
}

export function LobbyOverlay({
  hud,
  onSelectOutfit,
  onSetFighters,
  onStartMatch,
  onResume,
  onReturnLobby,
  onToggleMute,
}: LobbyOverlayProps) {
  // 1. LIVE 3D LOBBY SCREEN (Unobstructed Center Viewport + Bottom Dock)
  if (hud.phase === 'lobby') {
    return (
      <div className="pointer-events-none fixed inset-0 z-20 flex flex-col justify-between p-5">
        {/* Top Minimal Brand Header */}
        <div className="flex items-start justify-between">
          <div>
            <h1 className="font-display text-3xl font-bold tracking-wider text-white drop-shadow">
              BLOX<span className="text-amber-400">FIRE</span>
            </h1>
            <p className="mt-0.5 text-xs font-medium text-zinc-200/90 drop-shadow">
              Bermuda Island · 3D Blocky Battle Royale
            </p>
          </div>

          <button
            type="button"
            onClick={onToggleMute}
            className="pointer-events-auto flex items-center gap-2 rounded-lg border border-white/15 bg-zinc-950/85 px-3.5 py-2 text-xs font-medium text-zinc-100 transition-colors hover:bg-zinc-800 whitespace-nowrap shrink-0"
          >
            {hud.muted ? <VolumeX className="h-4 w-4 text-red-400" /> : <Volume2 className="h-4 w-4 text-amber-400" />}
            <span>{hud.muted ? 'Sound Off' : 'Sound On'}</span>
          </button>
        </div>

        {/* Unified Bottom Control Dock (Zero Center Occlusion) */}
        <div className="pointer-events-auto mx-auto flex w-[min(920px,95vw)] flex-col gap-3 rounded-xl border border-white/15 bg-zinc-950/90 p-4 shadow-2xl">
          <div className="flex flex-wrap items-center justify-between gap-4">
            {/* Character Outfit Selector */}
            <div className="flex flex-col gap-1.5">
              <span className="text-xs font-medium text-zinc-400">Operative Loadout</span>
              <div className="flex flex-wrap items-center gap-1.5">
                {OUTFIT_PRESETS.map((outfit) => {
                  const active = outfit.id === hud.selectedOutfitId;
                  return (
                    <button
                      key={outfit.id}
                      type="button"
                      onClick={() => onSelectOutfit(outfit.id)}
                      className={`rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                        active
                          ? 'border-amber-400 bg-amber-500/15 text-amber-300'
                          : 'border-white/10 bg-zinc-900 text-zinc-300 hover:border-white/25 hover:text-white'
                      }`}
                    >
                      {outfit.name}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Match Size Selector */}
            <div className="flex flex-col gap-1.5">
              <span className="text-xs font-medium text-zinc-400">Match Mode</span>
              <div className="flex items-center gap-1 rounded-lg bg-zinc-900 p-1">
                <button
                  type="button"
                  onClick={() => onSetFighters(12)}
                  className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                    hud.fighterCount === 12 ? 'bg-zinc-700 text-white' : 'text-zinc-400 hover:text-white'
                  }`}
                >
                  Blitz (12)
                </button>
                <button
                  type="button"
                  onClick={() => onSetFighters(20)}
                  className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                    hud.fighterCount === 20 ? 'bg-zinc-700 text-white' : 'text-zinc-400 hover:text-white'
                  }`}
                >
                  Classic (20)
                </button>
              </div>
            </div>

            {/* Primary CTA */}
            <button
              type="button"
              onClick={onStartMatch}
              className="flex items-center gap-2 rounded-lg bg-amber-500 px-7 py-3 font-display text-base font-bold tracking-wide text-zinc-950 shadow-lg transition-colors hover:bg-amber-400 whitespace-nowrap shrink-0"
            >
              <Play className="h-4 w-4 fill-zinc-950" />
              <span>Drop In</span>
            </button>
          </div>

          {/* Compact Single-Line Controls Legend */}
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 border-t border-white/10 pt-2.5 text-[11px] text-zinc-400">
            <span>WASD Move · Arrow Keys Aim · Shift Sprint · Space Jump/Eject · C Crouch</span>
            <span>F / Enter / LMB Shoot · V / RMB Scope · R Reload · G Gloo Wall · H Medkit · 1-3 Weapons</span>
          </div>
        </div>
      </div>
    );
  }

  // 2. PAUSE MODAL
  if (hud.phase === 'paused') {
    return (
      <div className="fixed inset-0 z-30 flex items-center justify-center bg-zinc-950/75 p-4">
        <div className="w-full max-w-sm rounded-xl border border-white/15 bg-zinc-900 p-6 shadow-2xl">
          <h2 className="font-display text-2xl font-bold text-white">Match Paused</h2>
          <p className="mt-1 text-xs text-zinc-400">
            Alive: {hud.aliveCount} · Eliminations: {hud.kills}
          </p>

          <div className="mt-5 space-y-2 text-xs text-zinc-300">
            <div className="flex justify-between border-b border-white/10 pb-1.5">
              <span>Move (Front / Back / Left / Right)</span>
              <span className="font-mono-num text-zinc-100">W / S / A / D</span>
            </div>
            <div className="flex justify-between border-b border-white/10 pb-1.5">
              <span>Aim / Turn Camera</span>
              <span className="font-mono-num text-zinc-100">Arrow Keys</span>
            </div>
            <div className="flex justify-between border-b border-white/10 pb-1.5">
              <span>Shoot / Scope / Reload</span>
              <span className="font-mono-num text-zinc-100">F or Enter / V / R</span>
            </div>
            <div className="flex justify-between border-b border-white/10 pb-1.5">
              <span>Gloo Wall / Medkit / Loot</span>
              <span className="font-mono-num text-zinc-100">G / H / E</span>
            </div>
          </div>

          <div className="mt-6 flex flex-col gap-2.5">
            <button
              type="button"
              onClick={onResume}
              className="w-full rounded-lg bg-amber-500 py-2.5 font-display text-sm font-bold text-zinc-950 transition-colors hover:bg-amber-400"
            >
              Resume Match
            </button>
            <button
              type="button"
              onClick={onReturnLobby}
              className="w-full rounded-lg border border-white/15 bg-zinc-800 py-2.5 text-xs font-semibold text-zinc-200 transition-colors hover:bg-zinc-700"
            >
              Quit to Lobby
            </button>
          </div>
        </div>
      </div>
    );
  }

  // 3. BOOYAH! VICTORY OR ELIMINATED POST-MATCH SUMMARY
  if (hud.phase === 'victory' || hud.phase === 'eliminated') {
    const isWin = hud.phase === 'victory';
    return (
      <div className="pointer-events-none fixed inset-0 z-30 flex items-end justify-center p-6 sm:items-center">
        <div className="pointer-events-auto w-full max-w-md rounded-xl border border-white/15 bg-zinc-950/92 p-6 shadow-2xl">
          <div className="flex items-center justify-between">
            <div>
              <h2
                className={`font-display text-4xl font-bold tracking-wider ${
                  isWin ? 'text-amber-400' : 'text-red-500'
                }`}
              >
                {isWin ? 'BOOYAH!' : 'ELIMINATED'}
              </h2>
              <p className="mt-1 text-xs text-zinc-400">
                {isWin
                  ? 'You outlasted every blocky operative on the island.'
                  : `Eliminated by ${hud.eliminatedBy || 'Enemy Operative'}`}
              </p>
            </div>
            <div className="flex flex-col items-end">
              {isWin && <Trophy className="mb-1 h-6 w-6 text-amber-400" />}
              <span className="font-mono-num text-2xl font-bold text-white">
                #{hud.placement}
                <span className="text-sm text-zinc-500">/{hud.totalFighters}</span>
              </span>
            </div>
          </div>

          <div className="mt-5 grid grid-cols-2 gap-3 border-y border-white/10 py-4">
            <div>
              <div className="text-xs text-zinc-400">Eliminations</div>
              <div className="font-mono-num text-xl font-bold text-white">{hud.kills}</div>
            </div>
            <div>
              <div className="text-xs text-zinc-400">Headshots</div>
              <div className="font-mono-num text-xl font-bold text-red-400">{hud.headshots}</div>
            </div>
            <div>
              <div className="text-xs text-zinc-400">Damage Dealt</div>
              <div className="font-mono-num text-xl font-bold text-amber-300">{hud.damageDealt}</div>
            </div>
            <div>
              <div className="text-xs text-zinc-400">Survived</div>
              <div className="font-mono-num text-xl font-bold text-white">{formatDuration(hud.survivalTime)}</div>
            </div>
          </div>

          <div className="mt-5 flex items-center gap-3">
            <button
              type="button"
              onClick={onStartMatch}
              className="flex flex-1 items-center justify-center gap-2 rounded-lg bg-amber-500 py-2.5 font-display text-sm font-bold text-zinc-950 transition-colors hover:bg-amber-400"
            >
              <RotateCcw className="h-4 w-4" />
              <span>Play Again</span>
            </button>
            <button
              type="button"
              onClick={onReturnLobby}
              className="rounded-lg border border-white/15 bg-zinc-800 px-4 py-2.5 text-xs font-semibold text-zinc-200 transition-colors hover:bg-zinc-700"
            >
              Lobby
            </button>
          </div>
        </div>
      </div>
    );
  }

  return null;
}
