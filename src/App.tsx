import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Play, RotateCcw, Volume2, VolumeX } from 'lucide-react';
import { GameHud } from './components/GameHud';
import { VirtualJoystick } from './components/VirtualJoystick';
import { soundEngine } from './game/audio';
import { BuildingFootprint } from './game/city';
import { GameMode, GraphicsQualityMode, HudSnapshot, InputState, TimeOfDay, WeatherType } from './game/types';
import { ViceEngine } from './game/ViceEngine';
import { createInitialWeaponSlots, WEAPON_SPECS } from './game/weapons';

const INITIAL_HUD: HudSnapshot = {
  health: 100,
  maxHealth: 100,
  armor: 50,
  stamina: 100,
  cash: 1500,
  wantedLevel: 0,
  speedKmh: 0,
  altitudeM: 0,
  inVehicle: false,
  vehicleKind: null,
  vehicleName: null,
  nearbyVehicleName: null,
  nearbyVehicleKind: null,
  district: 'Downtown Vice',
  interiorName: null,
  interactPrompt: null,
  ownedProperties: [],
  outfitIndex: 0,
  comboCount: 0,
  actionLabel: '',
  playerX: 0,
  playerZ: 22,
  playerHeading: Math.PI,
  cameraYaw: 0,
  weapon: {
    equipped: 'unarmed',
    name: WEAPON_SPECS.unarmed.name,
    shortLabel: WEAPON_SPECS.unarmed.shortLabel,
    isFirearm: false,
    ammoInMag: 0,
    magSize: 0,
    reserveAmmo: 0,
    isReloading: false,
    reloadProgress: 0,
    isAiming: false,
    isCrouching: false,
    isSniperScoped: false,
    crosshairSpread: 0,
    reticleX: 0.5,
    reticleY: 0.5,
    pointerLocked: false,
    targetStatus: 'none',
    slots: createInitialWeaponSlots(),
  },
  hitMarkerTimer: 0,
  hitMarkerKill: false,
  emergencyActive: false,
  entities: [],
  timeOfDay: 'sunset',
  clockTimeStr: '18:12',
  weather: 'clear',
  mission: null,
  muted: false,
  fps: 60,
  graphicsMode: 'auto',
  effectiveQuality: 'medium',
};

export default function App() {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<ViceEngine | null>(null);
  const buildingsRef = useRef<BuildingFootprint[]>([]);

  const inputRef = useRef<InputState>({
    forward: false,
    backward: false,
    left: false,
    right: false,
    sprint: false,
    ascend: false,
    descend: false,
    jumpPressed: false,
    punchPressed: false,
    kickPressed: false,
    dodgePressed: false,
    blockHeld: false,
    interactPressed: false,
    hornPressed: false,
    fireHeld: false,
    aimHeld: false,
    reloadPressed: false,
    weaponSlotPressed: 0,
    nextWeaponPressed: false,
    crouchHeld: false,
    crouchTogglePressed: false,
    joyX: 0,
    joyY: 0,
    joyActive: false,
    lookDeltaX: 0,
    lookDeltaY: 0,
    zoomDelta: 0,
    aimNdcX: 0,
    aimNdcY: 0,
    pointerLocked: false,
  });

  const [mode, setMode] = useState<GameMode>('menu');
  const modeRef = useRef<GameMode>('menu');
  const [hud, setHud] = useState<HudSnapshot>(INITIAL_HUD);
  const [contextLost, setContextLost] = useState(false);

  const [touchMode, setTouchMode] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return (
      window.matchMedia?.('(pointer: coarse)').matches ||
      navigator.maxTouchPoints > 0 ||
      window.innerWidth < 768
    );
  });
  const [dockOpen, setDockOpen] = useState<boolean>(false);

  // Look drag & pinch-to-zoom state on canvas
  const lookPointerRef = useRef<{
    id: number | null;
    button: number;
    lastX: number;
    lastY: number;
    totalDist: number;
    isTouch: boolean;
  }>({ id: null, button: 0, lastX: 0, lastY: 0, totalDist: 0, isTouch: false });
  const activeTouchesRef = useRef<Map<number, { x: number; y: number }>>(new Map());
  const lastPinchDistRef = useRef<number | null>(null);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const engine = new ViceEngine(
      container,
      inputRef.current,
      (snap) => setHud(snap),
      (lost) => setContextLost(lost),
      (b) => {
        buildingsRef.current = b;
      },
    );
    engineRef.current = engine;
    buildingsRef.current = engine.getBuildings();

    const onWheel = (e: WheelEvent) => {
      if (modeRef.current !== 'playing') return;
      e.preventDefault();
      inputRef.current.zoomDelta += e.deltaY;
    };
    const onPointerLockChange = () => {
      const locked = Boolean(document.pointerLockElement);
      inputRef.current.pointerLocked = locked;
      if (locked) {
        inputRef.current.aimNdcX = 0;
        inputRef.current.aimNdcY = 0;
      }
    };
    container.addEventListener('wheel', onWheel, { passive: false });
    document.addEventListener('pointerlockchange', onPointerLockChange);

    return () => {
      container.removeEventListener('wheel', onWheel);
      document.removeEventListener('pointerlockchange', onPointerLockChange);
      engine.dispose();
      engineRef.current = null;
      soundEngine.dispose();
    };
  }, []);

  const updateMode = useCallback((next: GameMode) => {
    modeRef.current = next;
    setMode(next);
    engineRef.current?.setMode(next);
    if (next !== 'playing' && document.pointerLockElement) {
      try {
        document.exitPointerLock?.();
      } catch {
        // Ignore pointer lock exit failure
      }
    }
  }, []);

  const handleStartGame = useCallback(() => {
    soundEngine.init();
    updateMode('playing');
  }, [updateMode]);

  const handleSetTimeOfDay = useCallback((tod: TimeOfDay) => {
    engineRef.current?.setTimeOfDay(tod);
  }, []);

  const handleSetWeather = useCallback((weather: WeatherType) => {
    soundEngine.init();
    engineRef.current?.setWeather(weather);
  }, []);

  const handleCycleMission = useCallback(() => {
    engineRef.current?.cycleMission();
  }, []);

  const handleToggleMute = useCallback(() => {
    soundEngine.init();
    soundEngine.setMuted(!soundEngine.isMuted());
  }, []);

  const handleResetCamera = useCallback(() => {
    engineRef.current?.resetCameraBehindPlayer();
  }, []);

  const handleCycleZoom = useCallback(() => {
    engineRef.current?.cycleCameraZoom();
  }, []);

  const handleRespawn = useCallback(() => {
    engineRef.current?.respawnPlayer();
  }, []);

  const handleSelectWeaponSlot = useCallback((slotOneBased: number) => {
    soundEngine.init();
    engineRef.current?.selectWeaponSlot(slotOneBased);
  }, []);

  const handleReload = useCallback(() => {
    soundEngine.init();
    engineRef.current?.triggerReload();
  }, []);

  const handleSetGraphicsQuality = useCallback((quality: GraphicsQualityMode) => {
    engineRef.current?.setGraphicsQuality(quality);
  }, []);

  const handleTogglePointerLock = useCallback(() => {
    const container = mountRef.current;
    if (!container) return;
    try {
      if (document.pointerLockElement) {
        document.exitPointerLock?.();
      } else {
        const res = container.requestPointerLock?.() as unknown as Promise<void> | undefined;
        if (res && typeof res.catch === 'function') res.catch(() => {});
      }
    } catch {
      // Ignore pointer lock restrictions in sandboxed iframes
    }
  }, []);

  // Global keyboard bindings
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code === 'Escape') {
        if (modeRef.current === 'playing') updateMode('paused');
        else if (modeRef.current === 'paused') updateMode('playing');
        return;
      }

      if (e.code === 'KeyH' && modeRef.current === 'playing') {
        setDockOpen((prev) => !prev);
        return;
      }

      if (modeRef.current !== 'playing') return;

      const inp = inputRef.current;
      switch (e.code) {
        case 'KeyW':
        case 'ArrowUp':
          inp.forward = true;
          break;
        case 'KeyS':
        case 'ArrowDown':
          inp.backward = true;
          break;
        case 'KeyA':
        case 'ArrowLeft':
          inp.left = true;
          break;
        case 'KeyD':
        case 'ArrowRight':
          inp.right = true;
          break;
        case 'ShiftLeft':
        case 'ShiftRight':
          inp.sprint = true;
          break;
        case 'Space':
          e.preventDefault();
          inp.ascend = true;
          if (!e.repeat) inp.jumpPressed = true;
          break;
        case 'KeyC':
          inp.descend = true;
          if (!e.repeat) inp.dodgePressed = true;
          break;
        case 'ControlLeft':
          inp.descend = true;
          inp.crouchHeld = true;
          break;
        case 'KeyX':
          if (!e.repeat) inp.crouchTogglePressed = true;
          break;
        case 'KeyF':
          inp.fireHeld = true;
          if (!e.repeat) inp.punchPressed = true;
          break;
        case 'KeyR':
          if (!e.repeat) inp.reloadPressed = true;
          break;
        case 'Tab':
          e.preventDefault();
          if (!e.repeat) inp.nextWeaponPressed = true;
          break;
        case 'Digit1':
          if (!e.repeat) inp.weaponSlotPressed = 1;
          break;
        case 'Digit2':
          if (!e.repeat) inp.weaponSlotPressed = 2;
          break;
        case 'Digit3':
          if (!e.repeat) inp.weaponSlotPressed = 3;
          break;
        case 'Digit4':
          if (!e.repeat) inp.weaponSlotPressed = 4;
          break;
        case 'Digit5':
          if (!e.repeat) inp.weaponSlotPressed = 5;
          break;
        case 'Digit6':
          if (!e.repeat) inp.weaponSlotPressed = 6;
          break;
        case 'KeyQ':
          if (!e.repeat) inp.kickPressed = true;
          break;
        case 'KeyB':
          inp.blockHeld = true;
          break;
        case 'KeyE':
          if (!e.repeat) inp.interactPressed = true;
          break;
        case 'KeyG':
          if (!e.repeat) inp.hornPressed = true;
          break;
        case 'KeyM':
          if (!e.repeat) engineRef.current?.cycleMission();
          break;
        case 'KeyV':
          if (!e.repeat) engineRef.current?.cycleCameraZoom();
          break;
        case 'KeyL':
          if (!e.repeat) handleTogglePointerLock();
          break;
        case 'BracketLeft':
          inp.zoomDelta -= 140;
          break;
        case 'BracketRight':
          inp.zoomDelta += 140;
          break;
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      const inp = inputRef.current;
      switch (e.code) {
        case 'KeyW':
        case 'ArrowUp':
          inp.forward = false;
          break;
        case 'KeyS':
        case 'ArrowDown':
          inp.backward = false;
          break;
        case 'KeyA':
        case 'ArrowLeft':
          inp.left = false;
          break;
        case 'KeyD':
        case 'ArrowRight':
          inp.right = false;
          break;
        case 'ShiftLeft':
        case 'ShiftRight':
          inp.sprint = false;
          break;
        case 'Space':
          inp.ascend = false;
          break;
        case 'KeyC':
          inp.descend = false;
          break;
        case 'ControlLeft':
          inp.descend = false;
          inp.crouchHeld = false;
          break;
        case 'KeyF':
          inp.fireHeld = false;
          break;
        case 'KeyB':
          inp.blockHeld = false;
          break;
      }
    };

    const onBlur = () => {
      const inp = inputRef.current;
      inp.forward = false;
      inp.backward = false;
      inp.left = false;
      inp.right = false;
      inp.sprint = false;
      inp.ascend = false;
      inp.descend = false;
      inp.blockHeld = false;
      inp.fireHeld = false;
      inp.aimHeld = false;
      inp.crouchHeld = false;
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
    };
  }, [updateMode, handleTogglePointerLock]);

  // Canvas pointer look, independent mouse aiming, ADS aiming, pinch zoom & attack handlers
  const updateAimNdcFromClient = (el: HTMLDivElement, clientX: number, clientY: number) => {
    if (inputRef.current.pointerLocked) return;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    inputRef.current.aimNdcX = ((clientX - rect.left) / rect.width) * 2 - 1;
    inputRef.current.aimNdcY = -(((clientY - rect.top) / rect.height) * 2 - 1);
  };

  const handleCanvasPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (modeRef.current !== 'playing') return;
    soundEngine.init();
    if (e.pointerType === 'touch') {
      activeTouchesRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (activeTouchesRef.current.size === 2) {
        const pts = Array.from(activeTouchesRef.current.values());
        lastPinchDistRef.current = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      }
    } else {
      updateAimNdcFromClient(e.currentTarget, e.clientX, e.clientY);
      if (e.button === 2) {
        inputRef.current.aimHeld = true;
      } else if (e.button === 0) {
        if (!hud.inVehicle && hud.weapon.isFirearm) {
          inputRef.current.fireHeld = true;
          inputRef.current.punchPressed = true;
          return;
        }
        if (inputRef.current.aimHeld) {
          inputRef.current.fireHeld = true;
          inputRef.current.punchPressed = true;
          return;
        }
      }
    }

    if (lookPointerRef.current.id !== null) return;
    lookPointerRef.current = {
      id: e.pointerId,
      button: e.button,
      lastX: e.clientX,
      lastY: e.clientY,
      totalDist: 0,
      isTouch: e.pointerType === 'touch',
    };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handleCanvasPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (inputRef.current.pointerLocked && e.pointerType === 'mouse' && modeRef.current === 'playing') {
      if (Math.abs(e.movementX) < 140 && Math.abs(e.movementY) < 140) {
        inputRef.current.lookDeltaX += e.movementX;
        inputRef.current.lookDeltaY += e.movementY;
      }
      return;
    }

    if (e.pointerType === 'touch' && activeTouchesRef.current.has(e.pointerId)) {
      activeTouchesRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (activeTouchesRef.current.size === 2) {
        const pts = Array.from(activeTouchesRef.current.values());
        const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
        if (lastPinchDistRef.current !== null) {
          inputRef.current.zoomDelta += (lastPinchDistRef.current - dist) * 2.2;
        }
        lastPinchDistRef.current = dist;
        if (lookPointerRef.current.id === e.pointerId) {
          lookPointerRef.current.lastX = e.clientX;
          lookPointerRef.current.lastY = e.clientY;
        }
        return;
      }
    } else if (e.pointerType !== 'touch') {
      updateAimNdcFromClient(e.currentTarget, e.clientX, e.clientY);
    }

    const lp = lookPointerRef.current;
    if (lp.id !== e.pointerId) return;
    const dx = e.clientX - lp.lastX;
    const dy = e.clientY - lp.lastY;
    lp.lastX = e.clientX;
    lp.lastY = e.clientY;
    lp.totalDist += Math.hypot(dx, dy);

    if (Math.abs(dx) < 120 && Math.abs(dy) < 120) {
      inputRef.current.lookDeltaX += dx;
      inputRef.current.lookDeltaY += dy;
    }
  };

  const handleCanvasPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType === 'touch') {
      activeTouchesRef.current.delete(e.pointerId);
      if (activeTouchesRef.current.size < 2) {
        lastPinchDistRef.current = null;
      }
    } else {
      if (e.button === 0) {
        inputRef.current.fireHeld = false;
      }
      if (e.button === 2) {
        inputRef.current.aimHeld = false;
      }
    }

    const lp = lookPointerRef.current;
    if (lp.id !== e.pointerId) return;

    // Quick mouse click without drag triggers primary attack (left) or heavy kick when unarmed (right)
    if (!lp.isTouch && lp.totalDist < 6 && modeRef.current === 'playing') {
      if (e.button === 0) inputRef.current.punchPressed = true;
      else if (e.button === 2 && !hud.weapon.isFirearm) inputRef.current.kickPressed = true;
    }

    if (e.pointerType === 'touch' && activeTouchesRef.current.size === 1) {
      const entry = activeTouchesRef.current.entries().next().value;
      if (entry) {
        lp.id = entry[0];
        lp.button = 0;
        lp.lastX = entry[1].x;
        lp.lastY = entry[1].y;
        lp.totalDist = 10;
        lp.isTouch = true;
        return;
      }
    }
    lp.id = null;
  };

  return (
    <div className="relative h-screen w-screen overflow-hidden bg-zinc-950">
      {/* Dedicated stable WebGL canvas mount container */}
      <div
        ref={mountRef}
        onPointerDown={handleCanvasPointerDown}
        onPointerMove={handleCanvasPointerMove}
        onPointerUp={handleCanvasPointerUp}
        onPointerCancel={handleCanvasPointerUp}
        onContextMenu={(e) => e.preventDefault()}
        className={`absolute inset-0 h-full w-full touch-none ${
          mode === 'playing' && !hud.inVehicle && hud.weapon.isFirearm ? 'cursor-none' : 'cursor-crosshair'
        }`}
      />

      {/* WebGL Context Loss Guard */}
      {contextLost && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-zinc-950/95 p-6 text-center">
          <div className="max-w-sm rounded-xl border border-white/15 bg-zinc-900 p-6">
            <h2 className="font-display text-xl font-bold text-white">Graphics Context Paused</h2>
            <p className="mt-2 text-sm text-zinc-400">
              WebGL context was temporarily suspended by the browser. Waiting for automatic recovery.
            </p>
          </div>
        </div>
      )}

      {/* Active Gameplay HUD & Touch Controls */}
      {mode === 'playing' && (
        <>
          <GameHud
            hud={hud}
            buildings={buildingsRef.current}
            touchMode={touchMode}
            dockOpen={dockOpen}
            onToggleTouchMode={() => setTouchMode((prev) => !prev)}
            onToggleDock={() => setDockOpen((prev) => !prev)}
            onSetTimeOfDay={handleSetTimeOfDay}
            onSetWeather={handleSetWeather}
            onCycleMission={handleCycleMission}
            onToggleMute={handleToggleMute}
            onResetCamera={handleResetCamera}
            onCycleZoom={handleCycleZoom}
            onRespawn={handleRespawn}
            onSelectWeaponSlot={handleSelectWeaponSlot}
            onReload={handleReload}
            onSetGraphicsQuality={handleSetGraphicsQuality}
            onTogglePointerLock={handleTogglePointerLock}
            onPause={() => updateMode('paused')}
          />

          {touchMode && (
            <VirtualJoystick
              inputRef={inputRef}
              inVehicle={hud.inVehicle}
              vehicleKind={hud.vehicleKind}
              nearbyVehicleName={hud.nearbyVehicleName}
              nearbyVehicleKind={hud.nearbyVehicleKind}
              weapon={hud.weapon}
              onUnlockAudio={() => soundEngine.init()}
            />
          )}
        </>
      )}

      {/* Title Screen Overlay */}
      {mode === 'menu' && (
        <div className="fixed inset-0 z-40 flex items-center justify-center bg-zinc-950/55 p-6">
          <div className="w-full max-w-lg rounded-2xl border border-white/15 bg-zinc-950/92 p-7 shadow-2xl">
            <div className="text-xs font-semibold tracking-wider text-rose-400">
              Open-World Action Sandbox
            </div>
            <h1 className="mt-1 font-display text-4xl sm:text-5xl font-bold tracking-tight text-white">
              Vice Horizon
            </h1>
            <p className="mt-3 text-sm leading-relaxed text-zinc-300">
              Explore a sprawling metro from Ocean Crown Hotel and Downtown Vice through the
              Emerald Mountain Tunnel into Pinewood Valley, Fort Horizon Military Base, Seaport
              Freight Docks, and Vice Intl Airport. Switch between melee, 9mm, carbine, shotgun,
              and scoped sniper while evading police and emergency units.
            </p>

            <div className="mt-5 grid grid-cols-2 gap-2.5 rounded-xl border border-white/10 bg-zinc-900/90 p-3.5 text-xs text-zinc-300">
              <div>
                <span className="font-semibold text-white">Move / Look:</span> WASD + Drag
              </div>
              <div>
                <span className="font-semibold text-white">Sprint / Jump:</span> Shift / Space
              </div>
              <div>
                <span className="font-semibold text-white">Weapons:</span> 1–6 / Tab · R Reload
              </div>
              <div>
                <span className="font-semibold text-white">Aim / Shoot:</span> Right-Click · Click / F
              </div>
              <div>
                <span className="font-semibold text-white">Drive / Fly:</span> E Enter · Space Lift
              </div>
              <div>
                <span className="font-semibold text-white">Dodge / Crouch:</span> C Roll · X/Ctrl Crouch
              </div>
            </div>

            <div className="mt-6 flex items-center gap-3">
              <button
                type="button"
                onClick={handleStartGame}
                className="flex flex-1 items-center justify-center gap-2 rounded-lg bg-rose-500 px-5 py-3 font-display text-base font-bold tracking-wide text-white hover:bg-rose-400 transition-colors cursor-pointer whitespace-nowrap"
              >
                <Play className="h-4 w-4 fill-current" />
                <span>Play Now</span>
              </button>

              <button
                type="button"
                onClick={handleToggleMute}
                className="flex h-12 w-12 items-center justify-center rounded-lg border border-white/15 bg-zinc-900 text-zinc-200 hover:bg-zinc-800 transition-colors cursor-pointer shrink-0"
                aria-label={hud.muted ? 'Unmute Audio' : 'Mute Audio'}
              >
                {hud.muted ? <VolumeX className="h-5 w-5" /> : <Volume2 className="h-5 w-5" />}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Pause Menu Overlay */}
      {mode === 'paused' && (
        <div className="fixed inset-0 z-40 flex items-center justify-center bg-zinc-950/65 p-6">
          <div className="w-full max-w-sm rounded-2xl border border-white/15 bg-zinc-950/94 p-6 shadow-2xl">
            <h2 className="font-display text-2xl font-bold text-white">Game Paused</h2>
            <p className="mt-1 text-xs text-zinc-400">
              {hud.interiorName ?? hud.district} · {hud.clockTimeStr} · ${hud.cash.toLocaleString()}
            </p>

            <div className="mt-4 rounded-lg border border-white/10 bg-zinc-900/90 p-2.5">
              <div className="flex items-center justify-between text-[11px] text-zinc-400 mb-1.5">
                <span className="font-semibold text-zinc-200">Graphics Quality</span>
                <span className="font-mono-tabular">
                  {hud.fps} FPS · {hud.effectiveQuality.toUpperCase()}
                </span>
              </div>
              <div className="grid grid-cols-5 gap-1">
                {(['auto', 'low', 'medium', 'high', 'ultra'] as GraphicsQualityMode[]).map((q) => (
                  <button
                    key={q}
                    type="button"
                    onClick={() => handleSetGraphicsQuality(q)}
                    className={`rounded py-1 text-[11px] font-semibold capitalize transition-colors cursor-pointer ${
                      hud.graphicsMode === q
                        ? 'bg-rose-500 text-white'
                        : 'bg-zinc-950/70 text-zinc-400 hover:text-white hover:bg-zinc-800'
                    }`}
                  >
                    {q === 'medium' ? 'Med' : q}
                  </button>
                ))}
              </div>
            </div>

            <div className="mt-4 flex flex-col gap-2.5">
              <button
                type="button"
                onClick={() => updateMode('playing')}
                className="flex items-center justify-center gap-2 rounded-lg bg-rose-500 px-4 py-2.5 font-display text-sm font-bold text-white hover:bg-rose-400 transition-colors cursor-pointer"
              >
                <Play className="h-4 w-4 fill-current" />
                <span>Resume</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  handleRespawn();
                  updateMode('playing');
                }}
                className="flex items-center justify-center gap-2 rounded-lg border border-white/15 bg-zinc-900 px-4 py-2.5 text-sm font-semibold text-zinc-200 hover:bg-zinc-800 transition-colors cursor-pointer"
              >
                <RotateCcw className="h-4 w-4" />
                <span>Respawn at Plaza</span>
              </button>

              <button
                type="button"
                onClick={handleToggleMute}
                className="flex items-center justify-center gap-2 rounded-lg border border-white/15 bg-zinc-900 px-4 py-2.5 text-sm font-semibold text-zinc-200 hover:bg-zinc-800 transition-colors cursor-pointer"
              >
                {hud.muted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
                <span>{hud.muted ? 'Unmute Sound' : 'Mute Sound'}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
