import { Crosshair, Pause, Shield, Skull, Volume2, VolumeX } from 'lucide-react';
import { WEAPONS } from '../game/constants';
import { HudSnapshot } from '../game/types';
import { Minimap } from './Minimap';

interface GameHUDProps {
  hud: HudSnapshot;
  onEject: () => void;
  onToggleMute: () => void;
  onPause: () => void;
  onResumeAim: () => void;
  onSwitchSlot: (idx: number) => void;
  onUseMedkit: () => void;
  onDeployGloo: () => void;
}

function getCardinalLabel(yaw: number): string {
  // yaw = 0 faces -Z (North)
  let deg = ((-yaw * 180) / Math.PI) % 360;
  if (deg < 0) deg += 360;
  const dirs = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
  const idx = Math.round(deg / 45) % 8;
  return `${dirs[idx]} ${Math.round(deg).toString().padStart(3, '0')}°`;
}

export function GameHUD({
  hud,
  onEject,
  onToggleMute,
  onPause,
  onResumeAim,
  onSwitchSlot,
  onUseMedkit,
  onDeployGloo,
}: GameHUDProps) {
  const activeSlot = hud.slots[hud.activeSlot] ?? hud.slots[2];
  const activeSpec = activeSlot ? WEAPONS[activeSlot.weaponId] : WEAPONS.usp;
  const showSniperScope = hud.phase === 'playing' && hud.isAiming && activeSpec.isSniperScope;
  const spread = Math.max(4, Math.min(34, hud.crosshairSpread));

  return (
    <div className="pointer-events-none fixed inset-0 z-20 overflow-hidden">
      {/* Screen-edge Damage Vignette */}
      {hud.takingDamageAlpha > 0.02 && (
        <div
          className="fixed inset-0"
          style={{
            boxShadow: `inset 0 0 95px rgba(220, 38, 38, ${Math.min(0.75, hud.takingDamageAlpha)})`,
          }}
        />
      )}

      {/* Outside Blue Safe Zone Edge Tint */}
      {hud.inStorm && (
        <div
          className="fixed inset-0"
          style={{
            boxShadow: 'inset 0 0 80px rgba(56, 189, 248, 0.55)',
          }}
        />
      )}

      {/* AWM 4x Sniper Scope Overlay */}
      {showSniperScope && (
        <div className="fixed inset-0 flex items-center justify-center">
          <div
            className="h-[74vh] w-[74vh] max-h-[680px] max-w-[680px] rounded-full border-2 border-zinc-900"
            style={{
              boxShadow: '0 0 0 100vmax rgba(4, 6, 10, 0.94)',
            }}
          >
            <div className="relative h-full w-full">
              <div className="absolute left-0 right-0 top-1/2 h-px bg-zinc-950/90" />
              <div className="absolute bottom-0 left-1/2 top-0 w-px bg-zinc-950/90" />
              <div className="absolute left-1/2 top-1/2 h-2 w-2 -translate-x-1/2 -translate-y-1/2 rounded-full bg-red-500" />
              {/* Mildot ticks */}
              {[-18, -9, 9, 18].map((pct) => (
                <div
                  key={`v_${pct}`}
                  className="absolute left-1/2 h-px w-3 -translate-x-1/2 bg-zinc-950/90"
                  style={{ top: `${50 + pct}%` }}
                />
              ))}
              {[-18, -9, 9, 18].map((pct) => (
                <div
                  key={`h_${pct}`}
                  className="absolute top-1/2 h-3 w-px -translate-y-1/2 bg-zinc-950/90"
                  style={{ left: `${50 + pct}%` }}
                />
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Dynamic Center Crosshair & Hitmarker */}
      {hud.phase === 'playing' && !showSniperScope && (
        <div className="fixed left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2">
          <div className="relative h-1 w-1">
            {/* Center Dot */}
            <div className="absolute left-1/2 top-1/2 h-1 w-1 -translate-x-1/2 -translate-y-1/2 rounded-full bg-amber-300" />
            {/* 4 Expanding Ticks */}
            <div
              className="absolute left-1/2 h-2.5 w-0.5 -translate-x-1/2 bg-white shadow"
              style={{ bottom: `${spread}px` }}
            />
            <div
              className="absolute left-1/2 h-2.5 w-0.5 -translate-x-1/2 bg-white shadow"
              style={{ top: `${spread}px` }}
            />
            <div
              className="absolute top-1/2 h-0.5 w-2.5 -translate-y-1/2 bg-white shadow"
              style={{ right: `${spread}px` }}
            />
            <div
              className="absolute top-1/2 h-0.5 w-2.5 -translate-y-1/2 bg-white shadow"
              style={{ left: `${spread}px` }}
            />
          </div>
        </div>
      )}

      {/* Hitmarker X Flash */}
      {hud.hitmarkerAlpha > 0.04 && (
        <div
          className="fixed left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2"
          style={{ opacity: hud.hitmarkerAlpha }}
        >
          <div className="relative h-7 w-7">
            <div
              className={`absolute left-1/2 top-1/2 h-0.5 w-6 -translate-x-1/2 -translate-y-1/2 rotate-45 ${
                hud.hitmarkerType === 'head' || hud.hitmarkerType === 'kill' ? 'bg-red-500' : 'bg-white'
              }`}
            />
            <div
              className={`absolute left-1/2 top-1/2 h-0.5 w-6 -translate-x-1/2 -translate-y-1/2 -rotate-45 ${
                hud.hitmarkerType === 'head' || hud.hitmarkerType === 'kill' ? 'bg-red-500' : 'bg-white'
              }`}
            />
          </div>
        </div>
      )}

      {/* Floating 3D-Projected Damage Numbers */}
      {hud.damagePopups.map((pop) => (
        <div
          key={pop.id}
          className={`fixed -translate-x-1/2 -translate-y-1/2 font-display font-bold tracking-tight drop-shadow ${
            pop.headshot ? 'text-xl text-red-500' : 'text-base text-amber-300'
          }`}
          style={{
            left: `${Math.max(5, Math.min(95, pop.screenX * 100))}%`,
            top: `${Math.max(5, Math.min(90, pop.screenY * 100))}%`,
          }}
        >
          {pop.amount}
          {pop.headshot ? '!' : ''}
        </div>
      ))}

      {/* Top-Left: Radar Minimap */}
      <div className="fixed left-4 top-4">
        <Minimap hud={hud} />
      </div>

      {/* Top-Center: Compass + Match Alive & Kills Counter */}
      <div className="fixed left-1/2 top-4 flex -translate-x-1/2 flex-col items-center gap-2">
        <div className="flex items-center gap-4 rounded-lg border border-white/15 bg-zinc-950/88 px-4 py-2 text-xs font-medium text-zinc-200 shadow-lg">
          <span className="font-mono-num text-amber-400">{getCardinalLabel(hud.playerYaw)}</span>
          <span className="text-zinc-600">|</span>
          <span className="flex items-center gap-1.5 font-mono-num">
            <span className="text-zinc-400">Alive</span>
            <span className="text-sm font-bold text-white">{hud.aliveCount}</span>
          </span>
          <span className="text-zinc-600">|</span>
          <span className="flex items-center gap-1.5 font-mono-num">
            <Skull className="h-3.5 w-3.5 text-amber-400" />
            <span className="text-sm font-bold text-white">{hud.kills}</span>
          </span>
        </div>

        {/* Tactical Announcements */}
        {hud.announcement && (
          <div className="rounded-md border border-amber-500/40 bg-zinc-950/90 px-4 py-1.5 font-display text-xs font-semibold tracking-wider text-amber-300 shadow">
            {hud.announcement}
          </div>
        )}

        {/* Storm Warning */}
        {hud.inStorm && (
          <div className="rounded-md border border-sky-400/50 bg-sky-950/90 px-3 py-1 text-xs font-semibold text-sky-200">
            Outside Safe Zone — Move inside the white circle
          </div>
        )}
      </div>

      {/* Top-Right: Audio & Pause Controls + Kill Feed */}
      <div className="fixed right-4 top-4 flex flex-col items-end gap-2">
        <div className="pointer-events-auto flex items-center gap-2">
          <button
            type="button"
            onClick={onToggleMute}
            aria-label={hud.muted ? 'Unmute audio' : 'Mute audio'}
            className="flex h-9 w-9 items-center justify-center rounded-lg border border-white/15 bg-zinc-950/88 text-zinc-200 transition-colors hover:bg-zinc-800"
          >
            {hud.muted ? <VolumeX className="h-4 w-4 text-red-400" /> : <Volume2 className="h-4 w-4" />}
          </button>
          <button
            type="button"
            onClick={onPause}
            aria-label="Pause match"
            className="flex h-9 w-9 items-center justify-center rounded-lg border border-white/15 bg-zinc-950/88 text-zinc-200 transition-colors hover:bg-zinc-800"
          >
            <Pause className="h-4 w-4" />
          </button>
        </div>

        {/* Live Kill Feed */}
        <div className="flex flex-col items-end gap-1.5">
          {hud.killFeed.map((item) => (
            <div
              key={item.id}
              className={`flex items-center gap-2 rounded border px-2.5 py-1 text-xs ${
                item.isPlayerInvolved
                  ? 'border-amber-500/40 bg-zinc-950/92 text-amber-200'
                  : 'border-white/10 bg-zinc-950/82 text-zinc-300'
              }`}
            >
              <span className="font-semibold text-white">{item.killer}</span>
              <span className="font-mono-num text-[11px] text-zinc-400">
                [{item.weapon}
                {item.headshot ? ' HS' : ''}]
              </span>
              <span className="text-red-400">{item.victim}</span>
            </div>
          ))}
        </div>
      </div>

      {/* Cargo Plane Eject Prompt */}
      {hud.phase === 'plane' && (
        <div className="pointer-events-auto fixed bottom-24 left-1/2 flex -translate-x-1/2 flex-col items-center gap-2">
          <button
            type="button"
            onClick={onEject}
            className="rounded-lg bg-amber-500 px-8 py-3 font-display text-lg font-bold tracking-wide text-zinc-950 shadow-lg transition-colors hover:bg-amber-400"
          >
            EJECT NOW [SPACE]
          </button>
          <span className="rounded bg-zinc-950/85 px-3 py-1 text-xs text-zinc-300">
            Jump over Clock Tower, Factory, Pochinok, Mill, or Shipyard
          </span>
        </div>
      )}

      {/* Skydiving Altitude Meter */}
      {hud.phase === 'skydive' && (
        <div className="fixed bottom-24 left-1/2 flex -translate-x-1/2 flex-col items-center gap-1.5 rounded-lg border border-white/15 bg-zinc-950/88 px-5 py-2.5 text-center">
          <span className="font-mono-num text-xl font-bold text-amber-400">{hud.altitude}m</span>
          <span className="text-xs text-zinc-300">
            {hud.parachuteOpen ? 'Parachute Open — Steer with WASD' : 'Freefalling — Press Space to Open Chute'}
          </span>
        </div>
      )}

      {/* Reload / Heal / Loot Center-Lower Status */}
      {hud.phase === 'playing' && (
        <div className="fixed bottom-32 left-1/2 flex -translate-x-1/2 flex-col items-center gap-2">
          {hud.isReloading && (
            <div className="w-48 rounded-md border border-white/15 bg-zinc-950/90 px-3 py-1.5">
              <div className="mb-1 flex justify-between text-[11px] font-medium text-amber-300">
                <span>Reloading</span>
                <span className="font-mono-num">{Math.round(hud.reloadProgress * 100)}%</span>
              </div>
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-zinc-800">
                <div className="h-full bg-amber-400" style={{ width: `${hud.reloadProgress * 100}%` }} />
              </div>
            </div>
          )}

          {hud.isHealing && (
            <div className="w-48 rounded-md border border-emerald-500/40 bg-zinc-950/90 px-3 py-1.5">
              <div className="mb-1 flex justify-between text-[11px] font-medium text-emerald-300">
                <span>Applying Medkit</span>
                <span className="font-mono-num">{Math.round(hud.healProgress * 100)}%</span>
              </div>
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-zinc-800">
                <div className="h-full bg-emerald-400" style={{ width: `${hud.healProgress * 100}%` }} />
              </div>
            </div>
          )}

          {hud.nearestLootLabel && !hud.isReloading && !hud.isHealing && (
            <div className="rounded-md border border-amber-500/40 bg-zinc-950/90 px-3.5 py-1.5 text-xs font-semibold text-amber-200">
              {hud.nearestLootLabel}
            </div>
          )}

          {!hud.pointerLocked && (
            <button
              type="button"
              onClick={onResumeAim}
              className="pointer-events-auto flex items-center gap-2 rounded-lg border border-amber-400/40 bg-zinc-950/90 px-4 py-1.5 text-xs font-medium text-amber-200 transition-colors hover:bg-zinc-900"
            >
              <Crosshair className="h-3.5 w-3.5 text-amber-400" />
              Keyboard: Arrow Keys to Aim · F / Enter to Shoot (or click for mouse aim)
            </button>
          )}
        </div>
      )}

      {/* Bottom Tactical Bar: HP, Armor, Tactical Items & Weapon Slots */}
      {hud.phase === 'playing' && (
        <div className="pointer-events-auto fixed bottom-4 left-1/2 flex w-[min(760px,95vw)] -translate-x-1/2 items-end justify-between gap-3 rounded-xl border border-white/12 bg-zinc-950/90 px-4 py-3 shadow-2xl">
          {/* Left: Quick Tactical Supplies (Medkit + Gloo Wall) */}
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onUseMedkit}
              className="flex flex-col items-center rounded-lg border border-white/10 bg-zinc-900 px-3 py-1.5 text-left transition-colors hover:border-emerald-400/60"
            >
              <span className="text-[10px] font-medium text-emerald-400">Medkit [H]</span>
              <span className="font-mono-num text-sm font-bold text-white">x{hud.medkits}</span>
            </button>
            <button
              type="button"
              onClick={onDeployGloo}
              className="flex flex-col items-center rounded-lg border border-white/10 bg-zinc-900 px-3 py-1.5 text-left transition-colors hover:border-sky-400/60"
            >
              <span className="text-[10px] font-medium text-sky-400">Gloo Wall [G]</span>
              <span className="font-mono-num text-sm font-bold text-white">x{hud.glooWalls}</span>
            </button>
          </div>

          {/* Center: HP & Armor Bars */}
          <div className="flex flex-1 flex-col gap-1.5 px-1">
            {/* Armor Bar */}
            <div className="flex items-center gap-2">
              <Shield className="h-3.5 w-3.5 text-sky-400 shrink-0" />
              <div className="h-2 flex-1 overflow-hidden rounded-sm bg-zinc-800">
                <div
                  className="h-full bg-sky-400 transition-all duration-150"
                  style={{ width: `${(hud.armor / hud.maxArmor) * 100}%` }}
                />
              </div>
              <span className="w-16 text-right font-mono-num text-[11px] text-zinc-400">
                V{hud.vestLevel} · H{hud.helmetLevel}
              </span>
            </div>
            {/* Health Bar */}
            <div className="flex items-center gap-2">
              <span className="w-3.5 text-center font-display text-xs font-bold text-emerald-400">+</span>
              <div className="h-3 flex-1 overflow-hidden rounded-sm bg-zinc-800">
                <div
                  className={`h-full transition-all duration-150 ${
                    hud.hp > 45 ? 'bg-emerald-500' : hud.hp > 22 ? 'bg-amber-500' : 'bg-red-500'
                  }`}
                  style={{ width: `${(hud.hp / hud.maxHp) * 100}%` }}
                />
              </div>
              <span className="w-16 text-right font-mono-num text-xs font-bold text-white">
                {hud.hp}/{hud.maxHp}
              </span>
            </div>
          </div>

          {/* Right: 3 Weapon Slots */}
          <div className="flex items-center gap-1.5">
            {hud.slots.map((slot, idx) => {
              const isSelected = idx === hud.activeSlot;
              const spec = slot ? WEAPONS[slot.weaponId] : null;
              return (
                <button
                  key={idx}
                  type="button"
                  onClick={() => onSwitchSlot(idx)}
                  disabled={!slot}
                  className={`flex min-w-[78px] flex-col rounded-lg border px-2.5 py-1.5 text-left transition-colors ${
                    isSelected
                      ? 'border-amber-400 bg-zinc-800 text-white'
                      : slot
                        ? 'border-white/10 bg-zinc-900 text-zinc-300 hover:border-white/25'
                        : 'border-white/5 bg-zinc-950/60 text-zinc-600'
                  }`}
                >
                  <div className="flex items-center justify-between text-[10px]">
                    <span className="font-mono-num text-zinc-400">{idx + 1}</span>
                    <span className="font-semibold text-amber-400">{spec ? spec.category : 'Empty'}</span>
                  </div>
                  <div className="truncate font-display text-xs font-bold">{spec ? spec.name : '—'}</div>
                  <div className="font-mono-num text-[11px] text-zinc-300">
                    {slot ? `${slot.ammoInMag}/${slot.reserveAmmo}` : '--'}
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
