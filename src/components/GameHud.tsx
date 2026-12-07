import {
  CloudLightning,
  CloudRain,
  Compass,
  Flag,
  Gamepad2,
  Pause,
  RotateCcw,
  RotateCw,
  SlidersHorizontal,
  Star,
  Sun,
  Volume2,
  VolumeX,
  ZoomIn,
} from 'lucide-react';
import { BuildingFootprint } from '../game/city';
import { GraphicsQualityMode, HudSnapshot, TimeOfDay, WeatherType } from '../game/types';
import { WEAPON_SPECS } from '../game/weapons';
import { MinimapRadar } from './MinimapRadar';

interface GameHudProps {
  hud: HudSnapshot;
  buildings: BuildingFootprint[];
  touchMode: boolean;
  dockOpen: boolean;
  onToggleTouchMode: () => void;
  onToggleDock: () => void;
  onSetTimeOfDay: (tod: TimeOfDay) => void;
  onSetWeather: (weather: WeatherType) => void;
  onCycleMission: () => void;
  onToggleMute: () => void;
  onResetCamera: () => void;
  onCycleZoom: () => void;
  onRespawn: () => void;
  onSelectWeaponSlot: (slotOneBased: number) => void;
  onReload: () => void;
  onSetGraphicsQuality: (quality: GraphicsQualityMode) => void;
  onTogglePointerLock: () => void;
  onPause: () => void;
}

export function GameHud({
  hud,
  buildings,
  touchMode,
  dockOpen,
  onToggleTouchMode,
  onToggleDock,
  onSetTimeOfDay,
  onSetWeather,
  onCycleMission,
  onToggleMute,
  onResetCamera,
  onCycleZoom,
  onRespawn,
  onSelectWeaponSlot,
  onReload,
  onSetGraphicsQuality,
  onTogglePointerLock,
  onPause,
}: GameHudProps) {
  const timeOptions: Array<{ id: TimeOfDay; label: string }> = [
    { id: 'auto', label: '24h' },
    { id: 'dawn', label: 'Dawn' },
    { id: 'noon', label: 'Noon' },
    { id: 'sunset', label: 'Sunset' },
    { id: 'night', label: 'Night' },
  ];

  const weatherOptions: Array<{ id: WeatherType; label: string; Icon: typeof Sun }> = [
    { id: 'clear', label: 'Clear', Icon: Sun },
    { id: 'rain', label: 'Rain', Icon: CloudRain },
    { id: 'storm', label: 'Storm', Icon: CloudLightning },
  ];

  const qualityOptions: Array<{ id: GraphicsQualityMode; label: string }> = [
    { id: 'auto', label: 'Auto' },
    { id: 'low', label: 'Low' },
    { id: 'medium', label: 'Med' },
    { id: 'high', label: 'High' },
    { id: 'ultra', label: 'Ultra' },
  ];

  const nearbyVerb =
    hud.nearbyVehicleKind === 'helicopter' || hud.nearbyVehicleKind === 'airplane'
      ? 'fly'
      : hud.nearbyVehicleKind === 'motorcycle'
        ? 'ride'
        : hud.nearbyVehicleKind === 'boat'
          ? 'pilot'
          : 'drive';

  const { weapon } = hud;
  const showCrosshair = !hud.inVehicle && weapon.isFirearm && !weapon.isSniperScoped;
  const gapPx = Math.round(5 + weapon.crosshairSpread * 380);
  const crossColor =
    weapon.targetStatus === 'hostile' || weapon.targetStatus === 'npc'
      ? 'bg-rose-500'
      : weapon.targetStatus === 'explosive' || weapon.targetStatus === 'vehicle'
        ? 'bg-amber-400'
        : 'bg-white/95';

  return (
    <>
      {/* Telescopic Sniper Optic Overlay */}
      {!hud.inVehicle && weapon.isSniperScoped && (
        <div className="pointer-events-none fixed inset-0 z-10 flex items-center justify-center overflow-hidden">
          <div
            className="relative rounded-full border-2 border-zinc-300/70"
            style={{
              width: 'min(72vmin, 540px)',
              height: 'min(72vmin, 540px)',
              boxShadow: '0 0 0 100vmax rgba(4, 5, 8, 0.94), inset 0 0 38px rgba(0, 0, 0, 0.72)',
            }}
          >
            {/* Horizontal & Vertical Mildot Crosshairs */}
            <div className="absolute inset-x-0 top-1/2 h-px -translate-y-1/2 bg-zinc-200/80" />
            <div className="absolute inset-y-0 left-1/2 w-px -translate-x-1/2 bg-zinc-200/80" />
            {/* Center Illuminated Red Reticle Dot */}
            <div className="absolute top-1/2 left-1/2 h-1.5 w-1.5 -translate-x-1/2 -translate-y-1/2 bg-rose-500" />
            {/* Mildot Stadia Ticks */}
            {[-72, -48, -24, 24, 48, 72].map((offset) => (
              <div
                key={`hx-${offset}`}
                className="absolute top-1/2 h-2 w-px -translate-y-1/2 bg-zinc-200/70"
                style={{ left: `calc(50% + ${offset}px)` }}
              />
            ))}
            {[-72, -48, -24, 24, 48, 72].map((offset) => (
              <div
                key={`vy-${offset}`}
                className="absolute left-1/2 h-px w-2 -translate-x-1/2 bg-zinc-200/70"
                style={{ top: `calc(50% + ${offset}px)` }}
              />
            ))}
            <div className="absolute bottom-6 left-1/2 -translate-x-1/2 font-mono-tabular text-[10px] tracking-widest text-emerald-300/85">
              M24 · 8X OPTIC
            </div>
          </div>
        </div>
      )}

      {/* Dynamic Ballistic Crosshair (follows independent mouse aim reticle or center when pointer-locked) */}
      {showCrosshair && (
        <div
          className="pointer-events-none fixed z-10 -translate-x-1/2 -translate-y-1/2"
          style={{
            left: `${weapon.reticleX * 100}%`,
            top: `${weapon.reticleY * 100}%`,
          }}
        >
          <div className="relative h-0 w-0">
            <span
              className={`absolute h-0.5 w-0.5 -translate-x-1/2 -translate-y-1/2 ${crossColor}`}
            />
            <span
              className={`absolute -top-px h-0.5 w-2.5 ${crossColor}`}
              style={{ right: `${gapPx}px` }}
            />
            <span
              className={`absolute -top-px h-0.5 w-2.5 ${crossColor}`}
              style={{ left: `${gapPx}px` }}
            />
            <span
              className={`absolute -left-px h-2.5 w-0.5 ${crossColor}`}
              style={{ bottom: `${gapPx}px` }}
            />
            <span
              className={`absolute -left-px h-2.5 w-0.5 ${crossColor}`}
              style={{ top: `${gapPx}px` }}
            />
          </div>
        </div>
      )}

      {/* Ballistic Hitmarker */}
      {!hud.inVehicle && hud.hitMarkerTimer > 0 && (
        <div
          className="pointer-events-none fixed z-20 -translate-x-1/2 -translate-y-1/2"
          style={{
            left: `${weapon.reticleX * 100}%`,
            top: `${weapon.reticleY * 100}%`,
          }}
        >
          <svg
            width="28"
            height="28"
            viewBox="0 0 28 28"
            className={hud.hitMarkerKill ? 'text-rose-500' : 'text-white'}
          >
            <path
              d="M5 5 L10 10 M23 5 L18 10 M5 23 L10 18 M23 23 L18 18"
              stroke="currentColor"
              strokeWidth="2.2"
              strokeLinecap="square"
            />
          </svg>
        </div>
      )}

      <div className="pointer-events-none fixed inset-0 z-20 flex flex-col justify-between p-2.5 sm:p-3.5">
        {/* Top Row */}
        <div className="flex items-start justify-between gap-2.5">
          {/* Top-Left: Slim Mission Whisper + Mobile Radar */}
          <div className="flex flex-col gap-1.5 max-w-[230px] sm:max-w-[300px]">
            {hud.mission && hud.mission.active && (
              <div className="pointer-events-auto rounded-md border border-amber-400/25 bg-zinc-950/84 px-2.5 py-1.5 shadow-sm">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 text-[11px] font-bold tracking-wide text-amber-300 truncate">
                    <Flag className="h-3 w-3 shrink-0" />
                    <span className="truncate">{hud.mission.title}</span>
                  </div>
                  <button
                    type="button"
                    onClick={onCycleMission}
                    className="rounded border border-white/12 bg-zinc-900 px-1.5 py-0.5 text-[10px] font-semibold text-zinc-300 hover:bg-zinc-800 hover:text-white transition-colors cursor-pointer whitespace-nowrap shrink-0"
                    title="Switch Mission (M)"
                  >
                    M
                  </button>
                </div>
                <p className="mt-0.5 text-[11px] leading-tight text-zinc-300 line-clamp-1">
                  {hud.mission.description}
                </p>
              </div>
            )}

            {touchMode && <MinimapRadar hud={hud} buildings={buildings} compact />}
          </div>

          {/* Top-Center: Transient Contextual Prompt / Action Toast */}
          <div className="hidden sm:flex flex-col items-center gap-1">
            {hud.interactPrompt && (
              <div className="rounded-md border border-amber-400/40 bg-zinc-950/90 px-3 py-1 text-xs font-semibold text-amber-200 shadow-sm whitespace-nowrap">
                Press E · {hud.interactPrompt}
              </div>
            )}
            {!hud.interactPrompt && hud.nearbyVehicleName && !hud.inVehicle && (
              <div className="rounded-md border border-sky-400/30 bg-zinc-950/86 px-3 py-1 text-xs font-medium text-sky-200 shadow-sm whitespace-nowrap">
                Press E to {nearbyVerb} {hud.nearbyVehicleName}
              </div>
            )}
            {hud.comboCount > 1 && (
              <div className="rounded-md border border-rose-400/35 bg-zinc-950/88 px-2.5 py-0.5 font-display text-xs font-bold tracking-wider text-rose-400 whitespace-nowrap">
                Combo x{hud.comboCount}
              </div>
            )}
            {hud.actionLabel && (
              <div className="rounded-md border border-emerald-400/30 bg-zinc-950/86 px-2.5 py-0.5 text-xs font-semibold text-emerald-300 whitespace-nowrap">
                {hud.actionLabel}
              </div>
            )}
          </div>

          {/* Top-Right: Tabular Cash, Wanted Stars & Compact Icon Triggers */}
          <div className="pointer-events-auto flex items-center gap-1.5">
            <div className="flex flex-col items-end rounded-md border border-white/12 bg-zinc-950/86 px-2.5 py-1 shadow-sm">
              <div className="flex items-baseline gap-2">
                <span className="font-mono-tabular text-[10px] text-zinc-400">
                  {hud.fps} FPS · {hud.effectiveQuality.toUpperCase()}
                </span>
                <span className="font-mono-tabular text-sm font-bold leading-tight text-emerald-400">
                  ${hud.cash.toLocaleString()}
                </span>
              </div>
              {hud.wantedLevel > 0 && (
                <div
                  className="mt-0.5 flex items-center gap-0.5"
                  aria-label={`Wanted level ${hud.wantedLevel} of 5`}
                >
                  {[1, 2, 3, 4, 5].map((starIdx) => (
                    <Star
                      key={starIdx}
                      className={`h-3 w-3 ${
                        starIdx <= hud.wantedLevel
                          ? 'fill-amber-400 text-amber-400'
                          : 'text-zinc-700'
                      }`}
                    />
                  ))}
                </div>
              )}
              {hud.emergencyActive && (
                <div className="mt-0.5 text-[9px] font-semibold tracking-wide text-sky-300 uppercase">
                  EMS En Route
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={onToggleDock}
              className={`flex h-9 w-9 items-center justify-center rounded-md border transition-colors cursor-pointer ${
                dockOpen
                  ? 'border-rose-400/50 bg-rose-500/20 text-rose-200'
                  : 'border-white/12 bg-zinc-950/86 text-zinc-200 hover:bg-zinc-800'
              }`}
              aria-label="World & Controls"
              title="World & Controls (H)"
            >
              <SlidersHorizontal className="h-4 w-4" />
            </button>

            <button
              type="button"
              onClick={onPause}
              className="flex h-9 w-9 items-center justify-center rounded-md border border-white/12 bg-zinc-950/86 text-zinc-100 hover:bg-zinc-800 transition-colors cursor-pointer"
              aria-label="Pause Game"
              title="Pause (Esc)"
            >
              <Pause className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Bottom Row */}
        <div className="flex items-end justify-between gap-3">
          {/* Bottom-Left: Minimal GPS Radar + Stat Strips */}
          <div className="hidden sm:block">
            {!touchMode && <MinimapRadar hud={hud} buildings={buildings} />}
          </div>

          {/* Bottom-Center: Collapsible Controls Drawer (Hidden by Default) */}
          <div className="pointer-events-auto mx-auto flex flex-col items-center">
            {dockOpen && (
              <div className="flex flex-wrap items-center justify-center gap-2 rounded-lg border border-white/15 bg-zinc-950/92 px-3 py-2 shadow-xl">
                <div className="flex items-center gap-1 rounded-md bg-zinc-900 p-0.5 border border-white/10">
                  {timeOptions.map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => onSetTimeOfDay(opt.id)}
                      className={`rounded px-2 py-1 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                        hud.timeOfDay === opt.id
                          ? 'bg-rose-500 text-white'
                          : 'text-zinc-400 hover:text-zinc-100'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>

                <div className="flex items-center gap-1 rounded-md bg-zinc-900 p-0.5 border border-white/10">
                  {weatherOptions.map(({ id, label, Icon }) => (
                    <button
                      key={id}
                      type="button"
                      onClick={() => onSetWeather(id)}
                      className={`flex items-center gap-1 rounded px-2 py-1 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                        hud.weather === id
                          ? 'bg-sky-500 text-white'
                          : 'text-zinc-400 hover:text-zinc-100'
                      }`}
                      title={`Weather: ${label}`}
                    >
                      <Icon className="h-3 w-3" />
                      <span>{label}</span>
                    </button>
                  ))}
                </div>

                <div className="flex items-center gap-1 rounded-md bg-zinc-900 p-0.5 border border-white/10">
                  {qualityOptions.map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => onSetGraphicsQuality(opt.id)}
                      className={`rounded px-2 py-1 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                        hud.graphicsMode === opt.id
                          ? 'bg-emerald-600 text-white'
                          : 'text-zinc-400 hover:text-zinc-100'
                      }`}
                      title={`Graphics Quality: ${opt.label}`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>

                <div className="flex items-center gap-1.5 border-l border-white/10 pl-2">
                  <button
                    type="button"
                    onClick={onResetCamera}
                    className="flex h-8 items-center gap-1 rounded-md border border-white/12 bg-zinc-900 px-2.5 text-xs font-medium text-zinc-200 hover:bg-zinc-800 transition-colors cursor-pointer whitespace-nowrap shrink-0"
                    title="Reset Camera Behind Player"
                  >
                    <Compass className="h-3.5 w-3.5" />
                    <span className="hidden sm:inline">Cam</span>
                  </button>

                  <button
                    type="button"
                    onClick={onCycleZoom}
                    className="flex h-8 items-center gap-1 rounded-md border border-white/12 bg-zinc-900 px-2.5 text-xs font-medium text-zinc-200 hover:bg-zinc-800 transition-colors cursor-pointer whitespace-nowrap shrink-0"
                    title="Cycle Camera Zoom (V / Scroll Wheel)"
                  >
                    <ZoomIn className="h-3.5 w-3.5" />
                    <span className="hidden sm:inline">Zoom</span>
                  </button>

                  <button
                    type="button"
                    onClick={onToggleTouchMode}
                    className={`flex h-8 items-center gap-1 rounded-md border px-2.5 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                      touchMode
                        ? 'border-rose-400/50 bg-rose-500/20 text-rose-200'
                        : 'border-white/12 bg-zinc-900 text-zinc-200 hover:bg-zinc-800'
                    }`}
                    title="Toggle Virtual Joystick & Touch Controls"
                  >
                    <Gamepad2 className="h-3.5 w-3.5" />
                    <span>Touch</span>
                  </button>

                  <button
                    type="button"
                    onClick={onTogglePointerLock}
                    className={`flex h-8 items-center gap-1 rounded-md border px-2.5 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                      weapon.pointerLocked
                        ? 'border-sky-400/50 bg-sky-500/20 text-sky-200'
                        : 'border-white/12 bg-zinc-900 text-zinc-200 hover:bg-zinc-800'
                    }`}
                    title="Toggle 360 Mouse Look Lock (L)"
                  >
                    <Compass className="h-3.5 w-3.5" />
                    <span className="hidden sm:inline">{weapon.pointerLocked ? '360° Lock' : 'Free Aim [L]'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={onToggleMute}
                    className="flex h-8 w-8 items-center justify-center rounded-md border border-white/12 bg-zinc-900 text-zinc-200 hover:bg-zinc-800 transition-colors cursor-pointer shrink-0"
                    aria-label={hud.muted ? 'Unmute Audio' : 'Mute Audio'}
                    title={hud.muted ? 'Unmute Audio' : 'Mute Audio'}
                  >
                    {hud.muted ? <VolumeX className="h-3.5 w-3.5" /> : <Volume2 className="h-3.5 w-3.5" />}
                  </button>

                  <button
                    type="button"
                    onClick={onRespawn}
                    className="flex h-8 items-center gap-1 rounded-md border border-white/12 bg-zinc-900 px-2.5 text-xs font-medium text-zinc-200 hover:bg-zinc-800 transition-colors cursor-pointer whitespace-nowrap shrink-0"
                    title="Respawn at Plaza"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    <span className="hidden sm:inline">Respawn</span>
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Bottom-Right: Vehicle Speedometer OR Compact Weapon & Ammo Arsenal Strip */}
          <div className="hidden sm:flex min-w-[220px] justify-end">
            {hud.inVehicle ? (
              <div className="rounded-md border border-white/12 bg-zinc-950/86 px-3 py-1.5 text-right shadow-sm">
                <div className="flex items-baseline justify-end gap-1.5">
                  <span className="font-mono-tabular text-xl font-bold leading-none text-white">
                    {hud.speedKmh}
                  </span>
                  <span className="text-[10px] font-semibold uppercase tracking-wider text-zinc-400">
                    km/h
                  </span>
                  {(hud.vehicleKind === 'helicopter' || hud.vehicleKind === 'airplane') && (
                    <span className="ml-1.5 font-mono-tabular text-xs font-semibold text-cyan-300">
                      {hud.altitudeM}m
                    </span>
                  )}
                </div>
                {hud.vehicleName && (
                  <div className="mt-0.5 text-[10px] font-medium text-zinc-400">
                    {hud.vehicleName}
                  </div>
                )}
              </div>
            ) : (
              <div className="pointer-events-auto flex flex-col items-end gap-1.5 rounded-md border border-white/12 bg-zinc-950/86 px-2.5 py-2 shadow-sm">
                <div className="flex w-full items-center justify-between gap-3">
                  <div className="text-left">
                    <div className="flex items-center gap-1.5 text-[11px] font-bold tracking-wide text-zinc-100">
                      <span>{weapon.name}</span>
                      {weapon.isCrouching && (
                        <span className="rounded bg-amber-500/20 border border-amber-400/40 px-1 py-0.5 text-[9px] font-bold leading-none text-amber-300">
                          CROUCH
                        </span>
                      )}
                    </div>
                    {weapon.isFirearm ? (
                      <div className="text-[10px] text-zinc-400">
                        {weapon.isReloading
                          ? 'Reloading...'
                          : 'Mouse Aim · LMB Fire · RMB Zoom · L 360° · R Reload'}
                      </div>
                    ) : (
                      <div className="text-[10px] text-zinc-400">
                        Melee · Click/F Attack · Q Kick · X Crouch
                      </div>
                    )}
                  </div>

                  {weapon.isFirearm && (
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={onReload}
                        disabled={weapon.isReloading || weapon.ammoInMag >= weapon.magSize || weapon.reserveAmmo <= 0}
                        className="flex h-6 w-6 items-center justify-center rounded border border-white/10 bg-zinc-900 text-zinc-300 hover:bg-zinc-800 disabled:opacity-35 cursor-pointer"
                        title="Reload (R)"
                      >
                        <RotateCw className="h-3 w-3" />
                      </button>
                      <div className="text-right font-mono-tabular">
                        <span
                          className={`text-base font-bold leading-none ${
                            weapon.ammoInMag === 0 ? 'text-rose-400' : 'text-white'
                          }`}
                        >
                          {weapon.ammoInMag}
                        </span>
                        <span className="text-xs text-zinc-500">/{weapon.reserveAmmo}</span>
                      </div>
                    </div>
                  )}
                </div>

                {weapon.isReloading && (
                  <div className="h-1 w-full overflow-hidden rounded-sm bg-zinc-800">
                    <div
                      className="h-full bg-amber-400 transition-[width] duration-75"
                      style={{ width: `${Math.round(weapon.reloadProgress * 100)}%` }}
                    />
                  </div>
                )}

                {/* 1-6 Quick Arsenal Slot Strip */}
                <div className="flex items-center gap-1">
                  {weapon.slots.map((slot, idx) => {
                    const spec = WEAPON_SPECS[slot.id];
                    const active = weapon.equipped === slot.id;
                    return (
                      <button
                        key={slot.id}
                        type="button"
                        onClick={() => onSelectWeaponSlot(idx + 1)}
                        className={`flex flex-col items-center rounded border px-1.5 py-0.5 text-[10px] leading-tight transition-colors cursor-pointer ${
                          active
                            ? 'border-rose-400/70 bg-rose-500/20 text-white font-bold'
                            : 'border-white/10 bg-zinc-900/90 text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800'
                        }`}
                        title={`${idx + 1}: ${spec.name}`}
                      >
                        <span className="text-[8px] text-zinc-500">{idx + 1}</span>
                        <span>{spec.shortLabel}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </>
  );
}
