import { useEffect, useRef } from 'react';
import { ISLAND_RADIUS, LANDMARKS } from '../game/constants';
import { HudSnapshot } from '../game/types';

interface MinimapProps {
  hud: HudSnapshot;
}

export function Minimap({ hud }: MinimapProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const size = canvas.width;
    const half = size * 0.5;
    const worldSpan = ISLAND_RADIUS * 2.25;
    const scale = size / worldSpan;

    const toX = (wx: number) => half + wx * scale;
    const toY = (wz: number) => half + wz * scale;

    // Ocean background
    ctx.fillStyle = '#0c4a6e';
    ctx.fillRect(0, 0, size, size);

    // Island landmass
    ctx.beginPath();
    ctx.arc(half, half, ISLAND_RADIUS * scale, 0, Math.PI * 2);
    ctx.fillStyle = '#3f6234';
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = '#d6c294';
    ctx.stroke();

    // Dirt road lines connecting Clock Tower to outer compounds
    ctx.strokeStyle = 'rgba(186, 168, 134, 0.55)';
    ctx.lineWidth = 2;
    const roadPairs: Array<[number, number, number, number]> = [
      [0, -8, 64, 32],
      [0, -8, -62, 42],
      [0, -8, -56, -58],
      [0, -8, 58, -54],
      [-62, 42, 64, 32],
    ];
    for (const [x1, z1, x2, z2] of roadPairs) {
      ctx.beginPath();
      ctx.moveTo(toX(x1), toY(z1));
      ctx.lineTo(toX(x2), toY(z2));
      ctx.stroke();
    }

    // Landmarks
    ctx.font = '600 8px "Plus Jakarta Sans", sans-serif';
    ctx.textAlign = 'center';
    for (const lm of LANDMARKS) {
      const lx = toX(lm.x);
      const ly = toY(lm.z);
      ctx.fillStyle = 'rgba(244, 244, 245, 0.25)';
      ctx.fillRect(lx - 4, ly - 4, 8, 8);
      ctx.fillStyle = 'rgba(255, 255, 255, 0.85)';
      ctx.fillText(lm.name, lx, ly - 6);
    }

    // Next Safe Zone (White dashed ring)
    if (hud.nextZoneRadius > 0) {
      ctx.save();
      ctx.beginPath();
      ctx.setLineDash([4, 3]);
      ctx.arc(toX(hud.nextZoneX), toY(hud.nextZoneZ), Math.max(1, hud.nextZoneRadius * scale), 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.9)';
      ctx.lineWidth = 1.4;
      ctx.stroke();
      ctx.restore();
    }

    // Current Blue Storm Zone
    ctx.beginPath();
    ctx.arc(toX(hud.currentZoneX), toY(hud.currentZoneZ), Math.max(1, hud.currentZoneRadius * scale), 0, Math.PI * 2);
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 2;
    ctx.stroke();

    // Dynamic Blips (Enemy Gunfire, Airdrops, Gloo Walls)
    for (const blip of hud.minimapBlips) {
      const bx = toX(blip.x);
      const by = toY(blip.z);
      if (blip.type === 'enemy_fire') {
        ctx.fillStyle = '#ef4444';
        ctx.beginPath();
        ctx.arc(bx, by, 3.2, 0, Math.PI * 2);
        ctx.fill();
      } else if (blip.type === 'airdrop') {
        ctx.fillStyle = '#facc15';
        ctx.fillRect(bx - 3.5, by - 3.5, 7, 7);
        ctx.strokeStyle = '#dc2626';
        ctx.lineWidth = 1.5;
        ctx.strokeRect(bx - 3.5, by - 3.5, 7, 7);
      } else if (blip.type === 'gloo') {
        ctx.fillStyle = '#7dd3fc';
        ctx.fillRect(bx - 2, by - 2, 4, 4);
      }
    }

    // Player Directional Arrow & View Cone
    const px = toX(hud.playerX);
    const py = toY(hud.playerZ);
    const heading = -hud.playerYaw; // 0 faces -Z (up on minimap)

    ctx.save();
    ctx.translate(px, py);
    ctx.rotate(heading);

    // Subtle field-of-view cone
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.arc(0, 0, 22, -Math.PI * 0.72, -Math.PI * 0.28);
    ctx.closePath();
    ctx.fillStyle = 'rgba(250, 204, 21, 0.22)';
    ctx.fill();

    // Crisp player triangle marker
    ctx.beginPath();
    ctx.moveTo(0, -6);
    ctx.lineTo(4.5, 5);
    ctx.lineTo(0, 2.5);
    ctx.lineTo(-4.5, 5);
    ctx.closePath();
    ctx.fillStyle = '#facc15';
    ctx.fill();
    ctx.strokeStyle = '#18181b';
    ctx.lineWidth = 1.2;
    ctx.stroke();

    ctx.restore();
  }, [hud]);

  return (
    <div className="pointer-events-none select-none">
      <div className="rounded-lg border border-white/15 bg-zinc-950/90 p-1.5 shadow-lg">
        <canvas ref={canvasRef} width={152} height={152} className="block rounded" />
        <div className="mt-1 flex items-center justify-between px-1 text-[11px] font-mono-num text-zinc-300">
          <span>Zone {hud.zonePhase}</span>
          <span className={hud.zoneShrinking ? 'text-sky-400 font-semibold' : 'text-zinc-200'}>
            {hud.zoneShrinking ? 'Shrinking' : 'Next'} {hud.zoneTimer}s
          </span>
        </div>
      </div>
    </div>
  );
}
