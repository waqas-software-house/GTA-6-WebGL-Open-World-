import { useEffect, useRef } from 'react';
import {
  BRIDGE_CENTERS_X,
  BuildingFootprint,
  CANAL_Z_MAX,
  CANAL_Z_MIN,
  ROAD_CENTERS_X,
  ROAD_CENTERS_Z,
  ROAD_HALF_WIDTH,
} from '../game/city';
import { mountainRoadCenterX } from '../game/terrain';
import { HudSnapshot } from '../game/types';

interface MinimapRadarProps {
  hud: HudSnapshot;
  buildings: BuildingFootprint[];
  compact?: boolean;
}

export function MinimapRadar({ hud, buildings, compact = false }: MinimapRadarProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const w = compact ? 118 : 152;
  const h = compact ? 84 : 106;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    if (canvas.width !== w * dpr || canvas.height !== h * dpr) {
      canvas.width = w * dpr;
      canvas.height = h * dpr;
    }

    ctx.save();
    ctx.scale(dpr, dpr);

    ctx.fillStyle = '#141b18';
    ctx.fillRect(0, 0, w, h);

    const scale = compact ? 0.62 : 0.78;
    const cx = w * 0.5;
    const cy = h * 0.5;

    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(hud.cameraYaw);
    ctx.translate(-hud.playerX * scale, -hud.playerZ * scale);

    ctx.fillStyle = '#a88c66';
    ctx.fillRect(84 * scale, -320 * scale, 42 * scale, 660 * scale);
    ctx.fillStyle = '#0e5874';
    ctx.fillRect(122 * scale, -320 * scale, 260 * scale, 660 * scale);

    ctx.fillStyle = '#7b5b3e';
    ctx.fillRect(91 * scale, -20 * scale, 47 * scale, 8 * scale);

    ctx.fillStyle = '#242731';
    ctx.fillRect(-225 * scale, 32 * scale, 103 * scale, 193 * scale);
    ctx.fillStyle = '#3b4050';
    ctx.fillRect(-154 * scale, 41 * scale, 24 * scale, 174 * scale);

    ctx.fillStyle = '#222631';
    ctx.fillRect(-120 * scale, -120 * scale, 204 * scale, 238 * scale);
    ctx.fillStyle = '#222e26';
    ctx.fillRect(-120 * scale, 146 * scale, 204 * scale, 96 * scale);

    ctx.fillStyle = '#0e5874';
    ctx.fillRect(-122 * scale, CANAL_Z_MIN * scale, 246 * scale, (CANAL_Z_MAX - CANAL_Z_MIN) * scale);

    ctx.fillStyle = '#3b3f4d';
    for (const rx of ROAD_CENTERS_X) {
      ctx.fillRect(
        (rx - ROAD_HALF_WIDTH) * scale,
        -122 * scale,
        ROAD_HALF_WIDTH * 2 * scale,
        366 * scale,
      );
    }
    for (const rz of ROAD_CENTERS_Z) {
      ctx.fillRect(
        -122 * scale,
        (rz - ROAD_HALF_WIDTH) * scale,
        206 * scale,
        ROAD_HALF_WIDTH * 2 * scale,
      );
    }

    ctx.fillStyle = '#64748b';
    for (const bx of BRIDGE_CENTERS_X) {
      ctx.fillRect((bx - ROAD_HALF_WIDTH - 1) * scale, 108 * scale, (ROAD_HALF_WIDTH * 2 + 2) * scale, 48 * scale);
    }

    ctx.strokeStyle = '#475569';
    ctx.lineWidth = 7 * scale;
    ctx.beginPath();
    for (let mz = -118; mz >= -236; mz -= 12) {
      const mx = mountainRoadCenterX(mz) * scale;
      const my = mz * scale;
      if (mz === -118) ctx.moveTo(mx, my);
      else ctx.lineTo(mx, my);
    }
    ctx.stroke();

    for (let i = 0; i < buildings.length; i++) {
      const b = buildings[i];
      if (b.category === 'bridge') continue;
      if (b.category === 'park' || b.isPark) ctx.fillStyle = '#2f5e36';
      else if (b.category === 'airport' || b.isAirport) ctx.fillStyle = '#3a4152';
      else if (b.category === 'hospital') ctx.fillStyle = '#cbd5e1';
      else if (b.category === 'mall') ctx.fillStyle = '#6d28d9';
      else if (b.category === 'hotel') ctx.fillStyle = '#be185d';
      else if (b.category === 'residential') ctx.fillStyle = '#78716c';
      else ctx.fillStyle = '#525768';

      ctx.fillRect(
        (b.x - b.w * 0.5) * scale,
        (b.z - b.d * 0.5) * scale,
        b.w * scale,
        b.d * scale,
      );
    }

    let missionEntity: { x: number; z: number } | null = null;
    for (let i = 0; i < hud.entities.length; i++) {
      const e = hud.entities[i];
      const ex = e.x * scale;
      const ey = e.z * scale;
      if (e.type === 'vehicle') {
        ctx.fillStyle = '#38bdf8';
        ctx.fillRect(ex - 2, ey - 2, 4, 4);
      } else if (e.type === 'truck' || e.type === 'bus') {
        ctx.fillStyle = '#fb923c';
        ctx.fillRect(ex - 2.4, ey - 2.4, 4.8, 4.8);
      } else if (e.type === 'motorcycle') {
        ctx.fillStyle = '#a78bfa';
        ctx.beginPath();
        ctx.arc(ex, ey, 2, 0, Math.PI * 2);
        ctx.fill();
      } else if (e.type === 'helicopter' || e.type === 'airplane') {
        ctx.strokeStyle = e.type === 'airplane' ? '#facc15' : '#22d3ee';
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.moveTo(ex - 3.2, ey);
        ctx.lineTo(ex + 3.2, ey);
        ctx.moveTo(ex, ey - 3.2);
        ctx.lineTo(ex, ey + 3.2);
        ctx.stroke();
      } else if (e.type === 'pickup') {
        ctx.fillStyle = '#4ade80';
        ctx.beginPath();
        ctx.arc(ex, ey, 2.2, 0, Math.PI * 2);
        ctx.fill();
      } else if (e.type === 'hostile') {
        ctx.fillStyle = '#fb7185';
        ctx.beginPath();
        ctx.arc(ex, ey, 2.1, 0, Math.PI * 2);
        ctx.fill();
      } else if (e.type === 'mission') {
        missionEntity = e;
        ctx.fillStyle = '#fbbf24';
        ctx.strokeStyle = '#09090b';
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.moveTo(ex, ey - 4.5);
        ctx.lineTo(ex + 4, ey);
        ctx.lineTo(ex, ey + 4.5);
        ctx.lineTo(ex - 4, ey);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      }
    }

    ctx.restore();

    if (missionEntity) {
      const dx = (missionEntity.x - hud.playerX) * scale;
      const dz = (missionEntity.z - hud.playerZ) * scale;
      const cosY = Math.cos(hud.cameraYaw);
      const sinY = Math.sin(hud.cameraYaw);
      const rx = dx * cosY - dz * sinY;
      const ry = dx * sinY + dz * cosY;
      const halfW = cx - 6;
      const halfH = cy - 6;
      if (Math.abs(rx) > halfW || Math.abs(ry) > halfH) {
        const edgeScale = Math.min(halfW / (Math.abs(rx) || 1), halfH / (Math.abs(ry) || 1));
        const mx = cx + rx * edgeScale;
        const my = cy + ry * edgeScale;
        ctx.fillStyle = '#fbbf24';
        ctx.strokeStyle = '#09090b';
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.arc(mx, my, 3.6, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
    }

    ctx.fillStyle = 'rgba(244, 63, 94, 0.16)';
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.arc(cx, cy, 22, -Math.PI * 0.5 - 0.4, -Math.PI * 0.5 + 0.4);
    ctx.closePath();
    ctx.fill();

    const relHeading = hud.cameraYaw - hud.playerHeading + Math.PI;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(relHeading);
    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = '#09090b';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(0, -5.5);
    ctx.lineTo(4.2, 4.5);
    ctx.lineTo(0, 2.4);
    ctx.lineTo(-4.2, 4.5);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();

    ctx.restore();
  }, [hud, buildings, w, h, compact]);

  const healthPct = Math.max(0, Math.min(100, (hud.health / hud.maxHealth) * 100));
  const armorPct = Math.max(0, Math.min(100, hud.armor));
  const staminaPct = Math.max(0, Math.min(100, hud.stamina));

  return (
    <div
      className="pointer-events-none select-none rounded-md border border-white/15 bg-zinc-950/88 p-1 shadow-lg"
      style={{ width: w + 10 }}
    >
      <div className="relative overflow-hidden rounded-sm border border-white/10">
        <canvas ref={canvasRef} style={{ width: w, height: h }} className="block" />
        <div className="absolute top-1 left-1 text-[9px] font-bold tracking-wider text-zinc-200 bg-zinc-950/80 px-1 rounded">
          N
        </div>
      </div>

      <div className="mt-1 grid grid-cols-3 gap-1">
        <div className="h-1 rounded-sm bg-zinc-800 overflow-hidden" title="Health">
          <div className="h-full bg-emerald-400 transition-[width] duration-100" style={{ width: `${healthPct}%` }} />
        </div>
        <div className="h-1 rounded-sm bg-zinc-800 overflow-hidden" title="Armor">
          <div className="h-full bg-sky-400 transition-[width] duration-100" style={{ width: `${armorPct}%` }} />
        </div>
        <div className="h-1 rounded-sm bg-zinc-800 overflow-hidden" title="Stamina">
          <div className="h-full bg-amber-400 transition-[width] duration-75" style={{ width: `${staminaPct}%` }} />
        </div>
      </div>

      <div className="mt-1 flex items-center justify-between px-0.5 text-[10px] leading-none text-zinc-300">
        <span className="truncate font-medium max-w-[104px]">{hud.interiorName ?? hud.district}</span>
        <span className="font-mono-tabular text-zinc-400">{hud.clockTimeStr}</span>
      </div>
    </div>
  );
}
