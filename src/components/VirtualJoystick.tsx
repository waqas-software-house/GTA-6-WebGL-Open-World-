import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Bike,
  Bus,
  Car,
  Crosshair,
  Flame,
  Footprints,
  Megaphone,
  Plane,
  RefreshCw,
  RotateCw,
  Shield,
  Truck,
  Wind,
  Zap,
} from 'lucide-react';
import { InputState, VehicleKind, WeaponHudState } from '../game/types';

interface VirtualJoystickProps {
  inputRef: React.MutableRefObject<InputState>;
  inVehicle: boolean;
  vehicleKind: VehicleKind | null;
  nearbyVehicleName: string | null;
  nearbyVehicleKind: VehicleKind | null;
  weapon: WeaponHudState;
  onUnlockAudio: () => void;
}

export function VirtualJoystick({
  inputRef,
  inVehicle,
  vehicleKind,
  nearbyVehicleName,
  nearbyVehicleKind,
  weapon,
  onUnlockAudio,
}: VirtualJoystickProps) {
  const baseRef = useRef<HTMLDivElement | null>(null);
  const pointerIdRef = useRef<number | null>(null);
  const [knob, setKnob] = useState<{ x: number; y: number; active: boolean; sprintLock: boolean }>({
    x: 0,
    y: 0,
    active: false,
    sprintLock: false,
  });
  const [sprintToggle, setSprintToggle] = useState(false);
  const [aimToggle, setAimToggle] = useState(false);

  useEffect(() => {
    inputRef.current.ascend = false;
    inputRef.current.descend = false;
    inputRef.current.blockHeld = false;
    inputRef.current.fireHeld = false;
    if (inVehicle || !weapon.isFirearm) {
      inputRef.current.aimHeld = false;
      setAimToggle(false);
    }
    return () => {
      inputRef.current.joyX = 0;
      inputRef.current.joyY = 0;
      inputRef.current.joyActive = false;
      inputRef.current.ascend = false;
      inputRef.current.descend = false;
      inputRef.current.blockHeld = false;
      inputRef.current.fireHeld = false;
      inputRef.current.aimHeld = false;
    };
  }, [inVehicle, vehicleKind, weapon.isFirearm, inputRef]);

  const maxRadius = 46;

  const updateStick = (clientX: number, clientY: number) => {
    const el = baseRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const cx = rect.left + rect.width * 0.5;
    const cy = rect.top + rect.height * 0.5;
    let dx = clientX - cx;
    let dy = clientY - cy;
    const dist = Math.hypot(dx, dy);
    if (dist > maxRadius) {
      dx = (dx / dist) * maxRadius;
      dy = (dy / dist) * maxRadius;
    }

    const normX = dx / maxRadius;
    const normY = dy / maxRadius;
    const mag = Math.hypot(normX, normY);
    const sprintLock = mag > 0.85;

    inputRef.current.joyX = normX;
    inputRef.current.joyY = normY;
    inputRef.current.joyActive = true;
    inputRef.current.sprint = sprintToggle || sprintLock;

    setKnob({ x: dx, y: dy, active: true, sprintLock });
  };

  const resetStick = () => {
    pointerIdRef.current = null;
    inputRef.current.joyX = 0;
    inputRef.current.joyY = 0;
    inputRef.current.joyActive = false;
    inputRef.current.sprint = sprintToggle;
    setKnob({ x: 0, y: 0, active: false, sprintLock: false });
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.stopPropagation();
    onUnlockAudio();
    if (pointerIdRef.current !== null) return;
    pointerIdRef.current = e.pointerId;
    e.currentTarget.setPointerCapture(e.pointerId);
    updateStick(e.clientX, e.clientY);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (pointerIdRef.current !== e.pointerId) return;
    e.stopPropagation();
    updateStick(e.clientX, e.clientY);
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (pointerIdRef.current !== e.pointerId) return;
    e.stopPropagation();
    resetStick();
  };

  const triggerJump = (e: React.PointerEvent) => {
    e.stopPropagation();
    onUnlockAudio();
    inputRef.current.jumpPressed = true;
    inputRef.current.ascend = true;
  };

  const releaseJump = (e: React.PointerEvent) => {
    e.stopPropagation();
    inputRef.current.ascend = false;
  };

  const triggerAscend = (e: React.PointerEvent) => {
    e.stopPropagation();
    onUnlockAudio();
    inputRef.current.ascend = true;
  };

  const releaseAscend = (e: React.PointerEvent) => {
    e.stopPropagation();
    inputRef.current.ascend = false;
  };

  const triggerDescend = (e: React.PointerEvent) => {
    e.stopPropagation();
    onUnlockAudio();
    inputRef.current.descend = true;
  };

  const releaseDescend = (e: React.PointerEvent) => {
    e.stopPropagation();
    inputRef.current.descend = false;
  };

  const pressFireOrPunch = (e: React.PointerEvent) => {
    e.stopPropagation();
    onUnlockAudio();
    inputRef.current.fireHeld = true;
    inputRef.current.punchPressed = true;
  };

  const releaseFireOrPunch = (e: React.PointerEvent) => {
    e.stopPropagation();
    inputRef.current.fireHeld = false;
  };

  const triggerKick = (e: React.PointerEvent) => {
    e.stopPropagation();
    onUnlockAudio();
    inputRef.current.kickPressed = true;
  };

  const triggerDodge = (e: React.PointerEvent) => {
    e.stopPropagation();
    onUnlockAudio();
    inputRef.current.dodgePressed = true;
  };

  const holdBlock = (e: React.PointerEvent) => {
    e.stopPropagation();
    onUnlockAudio();
    inputRef.current.blockHeld = true;
  };

  const releaseBlock = (e: React.PointerEvent) => {
    e.stopPropagation();
    inputRef.current.blockHeld = false;
  };

  const triggerReload = (e: React.PointerEvent) => {
    e.stopPropagation();
    onUnlockAudio();
    inputRef.current.reloadPressed = true;
  };

  const triggerNextWeapon = (e: React.PointerEvent) => {
    e.stopPropagation();
    onUnlockAudio();
    inputRef.current.nextWeaponPressed = true;
  };

  const toggleAim = (e: React.PointerEvent) => {
    e.stopPropagation();
    onUnlockAudio();
    const next = !aimToggle;
    setAimToggle(next);
    inputRef.current.aimHeld = next;
  };

  const triggerInteract = (e: React.PointerEvent) => {
    e.stopPropagation();
    onUnlockAudio();
    inputRef.current.interactPressed = true;
  };

  const triggerHorn = (e: React.PointerEvent) => {
    e.stopPropagation();
    onUnlockAudio();
    inputRef.current.hornPressed = true;
  };

  const toggleSprint = (e: React.PointerEvent) => {
    e.stopPropagation();
    onUnlockAudio();
    const next = !sprintToggle;
    setSprintToggle(next);
    inputRef.current.sprint = next || knob.sprintLock;
  };

  const toggleCrouch = (e: React.PointerEvent) => {
    e.stopPropagation();
    onUnlockAudio();
    inputRef.current.crouchTogglePressed = true;
  };

  const isAircraft =
    inVehicle && (vehicleKind === 'helicopter' || vehicleKind === 'airplane');
  const promptKind = inVehicle ? vehicleKind : nearbyVehicleKind;
  const VehicleIcon =
    promptKind === 'helicopter' || promptKind === 'airplane'
      ? Plane
      : promptKind === 'motorcycle'
        ? Bike
        : promptKind === 'truck'
          ? Truck
          : promptKind === 'bus'
            ? Bus
            : Car;
  const interactLabel = inVehicle
    ? 'Exit'
    : promptKind === 'helicopter' || promptKind === 'airplane'
      ? 'Fly'
      : promptKind === 'motorcycle'
        ? 'Ride'
        : promptKind === 'boat'
          ? 'Boat'
          : 'Drive';

  return (
    <>
      {/* Left-Thumb Analog Virtual Joystick */}
      <div
        ref={baseRef}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        aria-label="Movement Virtual Joystick"
        className="pointer-events-auto fixed bottom-6 left-5 z-30 flex h-32 w-32 items-center justify-center rounded-full border border-white/20 bg-zinc-950/75 touch-none"
      >
        {/* Inner directional crosshairs & sprint threshold ring */}
        <div
          className={`pointer-events-none absolute h-24 w-24 rounded-full border transition-colors ${
            knob.sprintLock ? 'border-amber-400/75' : 'border-white/10'
          }`}
        />
        <div className="pointer-events-none absolute h-px w-16 bg-white/10" />
        <div className="pointer-events-none absolute h-16 w-px bg-white/10" />

        {/* Thumb Puck */}
        <div
          className={`pointer-events-none h-13 w-13 rounded-full border-2 shadow-md transition-colors ${
            knob.active
              ? knob.sprintLock
                ? 'border-amber-300 bg-amber-500/85'
                : 'border-rose-300 bg-rose-500/85'
              : 'border-white/40 bg-zinc-800/90'
          }`}
          style={{
            transform: `translate3d(${knob.x}px, ${knob.y}px, 0)`,
          }}
        />
      </div>

      {/* Right-Thumb Action Pad */}
      <div className="pointer-events-auto fixed bottom-6 right-5 z-30 flex flex-col items-end gap-2.5 touch-none">
        {/* Top Row: Weapon Switch, Reload/Aim or Melee, and Contextual Vehicle Prompt */}
        <div className="flex items-center gap-2">
          {(inVehicle || nearbyVehicleName) && (
            <button
              type="button"
              onPointerDown={triggerInteract}
              className="flex h-12 w-12 flex-col items-center justify-center rounded-full border border-sky-400/60 bg-sky-500/90 text-white shadow-lg active:scale-95 transition-transform"
              aria-label={inVehicle ? 'Exit Vehicle' : 'Enter Vehicle'}
            >
              <VehicleIcon className="h-4 w-4" />
              <span className="text-[10px] font-bold leading-none mt-0.5">{interactLabel}</span>
            </button>
          )}

          {inVehicle && !isAircraft && (
            <button
              type="button"
              onPointerDown={triggerHorn}
              className="flex h-12 w-12 flex-col items-center justify-center rounded-full border border-amber-400/50 bg-zinc-900/90 text-amber-300 shadow-lg active:scale-95 transition-transform"
              aria-label="Vehicle Horn"
            >
              <Megaphone className="h-4 w-4" />
              <span className="text-[10px] font-semibold leading-none mt-0.5">Horn</span>
            </button>
          )}

          {!inVehicle && (
            <>
              <button
                type="button"
                onPointerDown={triggerNextWeapon}
                className="flex h-11 w-11 flex-col items-center justify-center rounded-full border border-white/25 bg-zinc-900/92 text-zinc-100 shadow-lg active:scale-95 transition-transform"
                aria-label="Switch Weapon"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                <span className="text-[9px] font-bold leading-none mt-0.5">{weapon.shortLabel}</span>
              </button>

              {weapon.isFirearm ? (
                <>
                  <button
                    type="button"
                    onPointerDown={triggerReload}
                    className="flex h-11 w-11 flex-col items-center justify-center rounded-full border border-amber-400/45 bg-zinc-900/90 text-amber-200 shadow-lg active:scale-95 transition-transform"
                    aria-label="Reload Weapon"
                  >
                    <RotateCw className="h-4 w-4" />
                    <span className="text-[9px] font-semibold leading-none mt-0.5">
                      {weapon.ammoInMag}/{weapon.reserveAmmo}
                    </span>
                  </button>

                  <button
                    type="button"
                    onPointerDown={toggleAim}
                    className={`flex h-12 w-12 flex-col items-center justify-center rounded-full border shadow-lg active:scale-95 transition-transform ${
                      aimToggle
                        ? 'border-sky-300 bg-sky-500 text-white'
                        : 'border-sky-400/45 bg-zinc-900/90 text-sky-200'
                    }`}
                    aria-label="Toggle Aim Sight"
                  >
                    <Crosshair className="h-4 w-4" />
                    <span className="text-[10px] font-bold leading-none mt-0.5">Aim</span>
                  </button>
                </>
              ) : (
                <>
                  <button
                    type="button"
                    onPointerDown={holdBlock}
                    onPointerUp={releaseBlock}
                    onPointerCancel={releaseBlock}
                    onPointerLeave={releaseBlock}
                    className="flex h-11 w-11 flex-col items-center justify-center rounded-full border border-sky-400/40 bg-zinc-900/90 text-sky-200 shadow-lg active:scale-95 transition-transform"
                    aria-label="Guard"
                  >
                    <Shield className="h-4 w-4" />
                    <span className="text-[9px] font-semibold leading-none mt-0.5">Guard</span>
                  </button>

                  <button
                    type="button"
                    onPointerDown={triggerKick}
                    className="flex h-12 w-12 flex-col items-center justify-center rounded-full border border-amber-400/50 bg-amber-600/90 text-white shadow-lg active:scale-95 transition-transform"
                    aria-label="Heavy Kick"
                  >
                    <Footprints className="h-4 w-4" />
                    <span className="text-[10px] font-bold leading-none mt-0.5">Kick</span>
                  </button>
                </>
              )}

              <button
                type="button"
                onPointerDown={triggerDodge}
                className="flex h-11 w-11 flex-col items-center justify-center rounded-full border border-emerald-400/40 bg-zinc-900/90 text-emerald-200 shadow-lg active:scale-95 transition-transform"
                aria-label="Dodge Roll"
              >
                <Wind className="h-4 w-4" />
                <span className="text-[9px] font-semibold leading-none mt-0.5">Dodge</span>
              </button>
            </>
          )}
        </div>

        {/* Bottom Row: Primary Movement / Flight / Attack Actions */}
        <div className="flex items-end gap-2.5">
          {isAircraft ? (
            <>
              <button
                type="button"
                onPointerDown={triggerDescend}
                onPointerUp={releaseDescend}
                onPointerCancel={releaseDescend}
                className="flex h-14 w-14 flex-col items-center justify-center rounded-full border border-white/30 bg-zinc-900/90 text-white shadow-lg active:scale-95 transition-transform"
                aria-label="Descend Aircraft"
              >
                <ArrowDown className="h-5 w-5" />
                <span className="text-[10px] font-semibold leading-none mt-0.5">
                  {vehicleKind === 'airplane' ? 'Dive' : 'Down'}
                </span>
              </button>

              <button
                type="button"
                onPointerDown={triggerAscend}
                onPointerUp={releaseAscend}
                onPointerCancel={releaseAscend}
                className="flex h-16 w-16 flex-col items-center justify-center rounded-full border-2 border-cyan-300/75 bg-cyan-600/90 text-white shadow-lg active:scale-95 transition-transform"
                aria-label="Ascend Aircraft"
              >
                <ArrowUp className="h-6 w-6" />
                <span className="text-[11px] font-bold leading-none mt-0.5">
                  {vehicleKind === 'airplane' ? 'Climb' : 'Lift'}
                </span>
              </button>
            </>
          ) : (
            <>
              {!inVehicle && (
                <>
                  <button
                    type="button"
                    onPointerDown={toggleCrouch}
                    className={`flex h-12 w-12 flex-col items-center justify-center rounded-full border shadow-lg active:scale-95 transition-transform ${
                      weapon.isCrouching
                        ? 'border-amber-300 bg-amber-500 text-zinc-950'
                        : 'border-white/25 bg-zinc-900/90 text-zinc-100'
                    }`}
                    aria-label="Toggle Crouch"
                  >
                    <ArrowDown className="h-4 w-4" />
                    <span className="text-[10px] font-semibold leading-none mt-0.5">Crouch</span>
                  </button>

                  <button
                    type="button"
                    onPointerDown={toggleSprint}
                    className={`flex h-12 w-12 flex-col items-center justify-center rounded-full border shadow-lg active:scale-95 transition-transform ${
                      sprintToggle
                        ? 'border-amber-300 bg-amber-500 text-zinc-950'
                        : 'border-white/25 bg-zinc-900/90 text-zinc-100'
                    }`}
                    aria-label="Toggle Sprint"
                  >
                    <Zap className="h-4 w-4" />
                    <span className="text-[10px] font-semibold leading-none mt-0.5">Run</span>
                  </button>
                </>
              )}

              <button
                type="button"
                onPointerDown={triggerJump}
                onPointerUp={releaseJump}
                onPointerCancel={releaseJump}
                className="flex h-14 w-14 flex-col items-center justify-center rounded-full border border-white/30 bg-zinc-900/90 text-white shadow-lg active:scale-95 transition-transform"
                aria-label={inVehicle ? 'Handbrake' : 'Jump'}
              >
                <ArrowUp className="h-5 w-5" />
                <span className="text-[10px] font-semibold leading-none mt-0.5">
                  {inVehicle ? 'Brake' : 'Jump'}
                </span>
              </button>

              {!inVehicle && (
                <button
                  type="button"
                  onPointerDown={pressFireOrPunch}
                  onPointerUp={releaseFireOrPunch}
                  onPointerCancel={releaseFireOrPunch}
                  className="flex h-16 w-16 flex-col items-center justify-center rounded-full border-2 border-rose-300/70 bg-rose-600/90 text-white shadow-lg active:scale-95 transition-transform"
                  aria-label={weapon.isFirearm ? 'Fire Weapon' : 'Attack'}
                >
                  {weapon.isFirearm ? <Crosshair className="h-6 w-6" /> : <Flame className="h-6 w-6" />}
                  <span className="text-[11px] font-bold leading-none mt-0.5">
                    {weapon.isFirearm ? 'Fire' : weapon.equipped === 'bat' ? 'Swing' : 'Punch'}
                  </span>
                </button>
              )}
            </>
          )}
        </div>
      </div>
    </>
  );
}
