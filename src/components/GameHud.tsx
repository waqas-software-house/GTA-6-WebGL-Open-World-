import {
  CloudLightning,
  CloudRain,
  Compass,
  Flag,
  Gamepad2,
  Pause,
  RotateCcw,
  SlidersHorizontal,
  Star,
  Sun,
  Volume2,
  VolumeX,
  ZoomIn,
} from 'lucide-react';
import { BuildingFootprint } from '../game/city';
import { HudSnapshot, TimeOfDay, WeatherType } from '../game/types';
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

  const nearbyVerb =
    hud.nearbyVehicleKind === 'helicopter' || hud.nearbyVehicleKind === 'airplane'
      ? 'fly'
      : hud.nearbyVehicleKind === 'motorcycle'
        ? 'ride'
        : 'drive';

  return (
    <div className="pointer-events-none fixed inset-0 z-20 flex flex-col justify-between p-2.5 sm:p-3.5">
      {/* Top Row */}
      <div className="flex items-start justify-between gap-2.5">
        {/* Top-Left: Slim Mission Whisper (only when active) + Mobile Radar */}
        <div className="flex flex-col gap-1.5 max-w-[230px] sm:max-w-[300px]">
          {hud.mission && hud.mission.active && (
            <div className="pointer-events-auto rounded-md border border-amber-400/25 bg-zinc-950/82 px-2.5 py-1.5 shadow-sm">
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
          {hud.nearbyVehicleName && !hud.inVehicle && (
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

        {/* Top-Right: Quiet Tabular Cash, Wanted Stars & Compact Icon Triggers */}
        <div className="pointer-events-auto flex items-center gap-1.5">
          <div className="flex flex-col items-end rounded-md border border-white/12 bg-zinc-950/85 px-2.5 py-1 shadow-sm">
            <div className="font-mono-tabular text-sm font-bold leading-tight text-emerald-400">
              ${hud.cash.toLocaleString()}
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
          </div>

          <button
            type="button"
            onClick={onToggleDock}
            className={`flex h-9 w-9 items-center justify-center rounded-md border transition-colors cursor-pointer ${
              dockOpen
                ? 'border-rose-400/50 bg-rose-500/20 text-rose-200'
                : 'border-white/12 bg-zinc-950/85 text-zinc-200 hover:bg-zinc-800'
            }`}
            aria-label="World & Controls"
            title="World & Controls (H)"
          >
            <SlidersHorizontal className="h-4 w-4" />
          </button>

          <button
            type="button"
            onClick={onPause}
            className="flex h-9 w-9 items-center justify-center rounded-md border border-white/12 bg-zinc-950/85 text-zinc-100 hover:bg-zinc-800 transition-colors cursor-pointer"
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

        {/* Bottom-Right: Minimal Vehicle Speedometer & Altitude (only when driving/flying) */}
        <div className="hidden sm:flex min-w-[140px] justify-end">
          {hud.inVehicle && (
            <div className="rounded-md border border-white/12 bg-zinc-950/85 px-3 py-1.5 text-right shadow-sm">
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
          )}
        </div>
      </div>
    </div>
  );
}
