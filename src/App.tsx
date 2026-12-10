import { useEffect, useRef, useState } from 'react';
import { GameHUD } from './components/GameHUD';
import { LobbyOverlay } from './components/LobbyOverlay';
import { OUTFIT_PRESETS } from './game/constants';
import { BloxFireEngine } from './game/engine';
import { HudSnapshot } from './game/types';

const INITIAL_HUD: HudSnapshot = {
  phase: 'lobby',
  pointerLocked: false,
  hp: 100,
  maxHp: 100,
  armor: 40,
  maxArmor: 100,
  helmetLevel: 0,
  vestLevel: 1,
  aliveCount: 20,
  totalFighters: 20,
  kills: 0,
  damageDealt: 0,
  headshots: 0,
  survivalTime: 0,
  placement: 20,
  eliminatedBy: '',
  altitude: 0,
  parachuteOpen: false,
  isCrouching: false,
  isSprinting: false,
  isAiming: false,
  isReloading: false,
  reloadProgress: 0,
  isHealing: false,
  healProgress: 0,
  crosshairSpread: 14,
  hitmarkerType: 'none',
  hitmarkerAlpha: 0,
  takingDamageAlpha: 0,
  inStorm: false,
  canEject: false,
  nearestLootLabel: null,
  activeSlot: 2,
  slots: [null, null, { weaponId: 'usp', ammoInMag: 12, reserveAmmo: 48 }],
  medkits: 2,
  glooWalls: 3,
  playerX: 0,
  playerZ: 0,
  playerYaw: 0,
  zonePhase: 1,
  zoneTimer: 22,
  zoneShrinking: false,
  currentZoneX: 0,
  currentZoneZ: 0,
  currentZoneRadius: 152,
  nextZoneX: 0,
  nextZoneZ: 0,
  nextZoneRadius: 95,
  killFeed: [],
  damagePopups: [],
  minimapBlips: [],
  announcement: null,
  muted: false,
  selectedOutfitId: OUTFIT_PRESETS[0].id,
  fighterCount: 20,
};

export default function App() {
  const canvasMountRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<BloxFireEngine | null>(null);
  const [hud, setHud] = useState<HudSnapshot>(INITIAL_HUD);
  const [webglError, setWebglError] = useState<string | null>(null);

  useEffect(() => {
    const container = canvasMountRef.current;
    if (!container) return;

    try {
      const engine = new BloxFireEngine(container, (snapshot) => {
        setHud(snapshot);
      });
      engineRef.current = engine;
    } catch (err) {
      setWebglError(err instanceof Error ? err.message : 'WebGL initialization failed');
    }

    return () => {
      engineRef.current?.dispose();
      engineRef.current = null;
    };
  }, []);

  const showInMatchHud = hud.phase === 'plane' || hud.phase === 'skydive' || hud.phase === 'playing';

  return (
    <div className="relative h-screen w-screen overflow-hidden bg-zinc-950">
      {/* Isolated WebGL Canvas Container */}
      <div ref={canvasMountRef} className="fixed inset-0 z-0 h-full w-full" />

      {/* Graceful WebGL Fallback */}
      {webglError && (
        <div className="fixed inset-0 z-40 flex items-center justify-center bg-zinc-950 p-6 text-center">
          <div className="max-w-md rounded-xl border border-white/15 bg-zinc-900 p-6">
            <h1 className="font-display text-2xl font-bold text-amber-400">BLOXFIRE</h1>
            <p className="mt-2 text-sm text-zinc-300">
              WebGL 3D rendering could not be initialized on this device: {webglError}
            </p>
          </div>
        </div>
      )}

      {/* Active Match HUD */}
      {showInMatchHud && (
        <GameHUD
          hud={hud}
          onEject={() => engineRef.current?.ejectFromPlane()}
          onToggleMute={() => engineRef.current?.toggleMute()}
          onPause={() => {
            window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyP' }));
          }}
          onResumeAim={() => engineRef.current?.requestPointerLock()}
          onSwitchSlot={(idx) => engineRef.current?.switchWeaponSlot(idx)}
          onUseMedkit={() => engineRef.current?.startHeal()}
          onDeployGloo={() => engineRef.current?.deployPlayerGlooWall()}
        />
      )}

      {/* Lobby, Pause, and Post-Match Overlays */}
      <LobbyOverlay
        hud={hud}
        onSelectOutfit={(id) => engineRef.current?.selectOutfit(id)}
        onSetFighters={(c) => engineRef.current?.setFighterCount(c)}
        onStartMatch={() => engineRef.current?.startMatch()}
        onResume={() => engineRef.current?.resumeGame()}
        onReturnLobby={() => engineRef.current?.returnToLobby()}
        onToggleMute={() => engineRef.current?.toggleMute()}
      />
    </div>
  );
}
