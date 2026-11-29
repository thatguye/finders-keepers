import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  AlertTriangle,
  ChevronRight,
  Flashlight,
  Map as MapIcon,
  Moon,
  MoreHorizontal,
  Radio,
  ShieldAlert,
  Vibrate,
  Volume2,
  WifiOff,
} from 'lucide-react';
import type { ChatMessage, ChatScope, LatLng, MapTheme, RoomState } from '../types/game';
import {
  evaluateOobState,
  filterVisiblePlayers,
  isInfectionLastManStanding,
} from '../game/rules';
import { formatCountdown, formatZoneSize } from '../game/geo';
import {
  disableFlashlightTorch,
  enableFlashlightTorch,
  type FlashColor,
} from '../services/hardware';
import { TacticalMap } from './TacticalMap';
import { SlideToConfirm } from './SlideToConfirm';
import { PocketModeOverlay } from './PocketModeOverlay';
import { RadioView } from './RadioView';

interface ActiveGameViewProps {
  room: RoomState;
  viewerId: string;
  userPos: LatLng;
  personalMapTheme: MapTheme;
  nowMs: number;
  isOnline: boolean;
  offlineQueueCount: number;
  stealthHaptic: boolean;
  flashColor: FlashColor | null;
  unreadChatCount: number;
  latestChatMsg: ChatMessage | null;
  pocketModeOpen: boolean;
  onSetPocketMode: (open: boolean) => void;
  onRadioVisibilityChange: (isOpen: boolean) => void;
  onToggleStealthHaptic: () => void;
  onSendText: (scope: ChatScope, text: string) => void;
  onSoloSkipHeadStart?: () => void;
  onOpenMoreMenu: () => void;
  onRunnerGotTagged: () => void;
  onResolveEmergency: () => void;
}

export const ActiveGameView: React.FC<ActiveGameViewProps> = ({
  room,
  viewerId,
  userPos,
  personalMapTheme,
  nowMs,
  isOnline,
  offlineQueueCount,
  stealthHaptic,
  flashColor,
  unreadChatCount,
  latestChatMsg,
  pocketModeOpen,
  onSetPocketMode,
  onRadioVisibilityChange,
  onToggleStealthHaptic,
  onSendText,
  onSoloSkipHeadStart,
  onOpenMoreMenu,
  onRunnerGotTagged,
  onResolveEmergency,
}) => {
  const [activeTab, setActiveTab] = useState<'map' | 'radio'>('map');
  const [flashlightMode, setFlashlightMode] = useState<'off' | 'hardware' | 'screen'>('off');
  const [recenterSignal, setRecenterSignal] = useState(0);

  const prevTabRef = useRef<'map' | 'radio'>('map');

  const viewer = room.players.find((p) => p.id === viewerId);
  const role = viewer?.role ?? 'spectator';
  const isHost = room.hostId === viewerId;

  useEffect(() => {
    if (prevTabRef.current !== activeTab) {
      prevTabRef.current = activeTab;
      onRadioVisibilityChange(activeTab === 'radio');
    }
  }, [activeTab, onRadioVisibilityChange]);

  useEffect(() => {
    return () => {
      disableFlashlightTorch();
      onRadioVisibilityChange(false);
    };
  }, [onRadioVisibilityChange]);

  const handleToggleFlashlight = async () => {
    if (flashlightMode !== 'off') {
      disableFlashlightTorch();
      setFlashlightMode('off');
      return;
    }
    const result = await enableFlashlightTorch();
    setFlashlightMode(result);
  };

  // Phase & Countdown telemetry
  const isHeadStart = room.phase === 'head_start';
  const activeCountdownMs = isHeadStart
    ? Math.max(0, (room.headStartEndsAt ?? nowMs) - nowMs)
    : Math.max(0, (room.roundEndsAt ?? nowMs) - nowMs);

  const pingIntervalMs = Math.max(1, room.settings.pingIntervalMin * 60_000);
  const nextPingMs = isHeadStart
    ? activeCountdownMs
    : room.nextPingAt
    ? Math.max(0, room.nextPingAt - nowMs)
    : null;

  const pingProgress =
    nextPingMs !== null
      ? Math.max(
          0,
          Math.min(
            1,
            1 -
              nextPingMs /
                (isHeadStart ? Math.max(1, room.settings.headStartMin * 60_000) : pingIntervalMs)
          )
        )
      : 0;

  const shrinkMs =
    room.settings.zoneShrinkEnabled && room.nextZoneTransitionAt
      ? Math.max(0, room.nextZoneTransitionAt - nowMs)
      : null;

  const zoneSubtext =
    room.currentZone.shape === 'circle'
      ? `${formatZoneSize(room.currentZone.diameterMeters, room.settings.units)}${
          shrinkMs !== null ? ` · shrinks ${formatCountdown(shrinkMs)}` : ' across'
        }`
      : room.currentZone.shape === 'polygon'
      ? `Custom zone${shrinkMs !== null ? ` · shrinks ${formatCountdown(shrinkMs)}` : ''}`
      : 'Open world · no boundary';

  const isLastManStanding = isInfectionLastManStanding(room);

  const leftMetricLabel =
    room.phase === 'head_start'
      ? 'Head start'
      : room.phase === 'emergency_pause'
      ? 'Paused'
      : isLastManStanding
      ? 'Last Standing'
      : 'Time left';

  // Runners remaining bar
  const totalRunners = Math.max(
    1,
    room.players.filter((p) => (p.initialRole ?? p.role) === 'runner').length
  );
  const activeRunnersCount = room.players.filter(
    (p) => p.role === 'runner' && !p.eliminated
  ).length;
  const runnersProgressPct = Math.max(0, Math.min(100, (activeRunnersCount / totalRunners) * 100));

  // OOB evaluation for viewer
  const oobEval = evaluateOobState(
    viewer?.oobStatus !== 'inside' && !!viewer?.oobStartedAt,
    viewer?.oobStartedAt,
    nowMs
  );

  // Strict asymmetrical fog-of-war markers (automatically reveals ALL players live during Infection LMS)
  const visibleMarkers = filterVisiblePlayers(viewer, room, nowMs);

  // All Hunters (including newly Infected) & authorized Spectators see Runner Radar Pings during Hunt
  // (Spectators on 1-minute delay only see ping snapshots at least 60s old)
  const visiblePings =
    room.phase === 'hunt' &&
    !isLastManStanding &&
    (role === 'hunter' ||
      (role === 'spectator' && room.settings.spectatorAccess !== 'disabled'))
      ? role === 'spectator' && room.settings.spectatorAccess === 'delayed_1m'
        ? room.pings.filter((pg) => nowMs - pg.pingedAt >= 60_000)
        : room.pings
      : [];

  const flashRingClass =
    flashColor === 'crimson'
      ? 'ring-red-500/90'
      : flashColor === 'amber'
      ? 'ring-amber-400/90'
      : flashColor === 'cyan'
      ? 'ring-cyan-400/90'
      : 'ring-emerald-400/90';

  const previewSender = latestChatMsg
    ? latestChatMsg.senderId === viewerId
      ? 'You'
      : latestChatMsg.senderName.replace(' (AI)', '')
    : null;

  const previewBody = latestChatMsg
    ? latestChatMsg.text ?? 'Radio transmission'
    : 'Tap to open Team & Global Radio';

  return (
    <div className="relative h-dvh w-full overflow-hidden bg-[#08090E] select-none">
      {/* Full-Bleed MapLibre GL JS Tactical Map */}
      <TacticalMap
        center={viewer?.lastPos ?? userPos}
        mapTheme={personalMapTheme}
        activeZone={room.currentZone}
        nextZonePreview={room.settings.zoneShrinkEnabled ? room.nextZonePreview : null}
        visibleMarkers={visibleMarkers}
        pings={visiblePings}
        viewerTrail={viewer?.trail}
        viewerId={viewerId}
        nowMs={nowMs}
        recenterSignal={recenterSignal}
        className="w-full h-full"
      />

      {/* Hunter Head Start ("Scatter") Countdown Lock Screen — zero Runner visibility */}
      <AnimatePresence>
        {isHeadStart && role === 'hunter' && activeTab === 'map' && (
          <motion.div
            data-testid="hunter-headstart-lock"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.22 }}
            className="fixed inset-0 z-[35] bg-[#08090E]/96 backdrop-blur-md flex flex-col items-center justify-center px-5 pt-36 pb-44 text-center pointer-events-auto"
          >
            <div className="max-w-sm w-full rounded-3xl bg-[#0D101B] border border-red-500/35 p-5 sm:p-6 shadow-2xl space-y-3.5">
              <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-red-500/15 border border-red-400/40 text-[11px] font-extrabold uppercase tracking-wider text-red-300">
                <span>Head Start · Scatter Phase</span>
              </div>
              <div className="font-display text-5xl sm:text-6xl font-extrabold text-white tabular-nums leading-none">
                {formatCountdown(activeCountdownMs)}
              </div>
              <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
                Runners are hiding right now. Hunter map vision is locked until the scatter timer
                reaches <span className="font-mono text-emerald-300">00:00</span>.
              </p>
              {room.isSoloDemo && onSoloSkipHeadStart && (
                <button
                  type="button"
                  data-testid="solo-skip-headstart-btn"
                  onClick={onSoloSkipHeadStart}
                  className="w-full min-h-[44px] rounded-xl bg-emerald-500 hover:bg-emerald-400 text-[#08090E] text-xs font-extrabold transition-colors"
                >
                  Skip Head Start (Demo)
                </button>
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Stealth Mode Visual Screen-Edge Flash Overlay */}
      {flashColor && (
        <div
          aria-hidden="true"
          className={`fk-edge-flash pointer-events-none fixed inset-0 z-50 ring-[10px] ring-inset ${flashRingClass}`}
        />
      )}

      {/* Top Unified 2-Column Dark Emerald Glass HUD Card (visible on Map tab) */}
      {activeTab === 'map' && (
        <div className="pointer-events-none fixed top-0 inset-x-0 z-30 pt-safe px-3 sm:px-4">
          <div className="max-w-lg mx-auto space-y-2">
            <div
              data-testid="hud-top-card"
              className="pointer-events-auto rounded-[22px] bg-[#0B0E17]/92 backdrop-blur-xl border border-emerald-500/20 shadow-2xl overflow-hidden"
            >
              {/* Top 2-Column Split */}
              <div className="grid grid-cols-2 divide-x divide-white/[0.08]">
                <div className="px-3 sm:px-4 py-2 sm:py-3">
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className={`text-[11px] sm:text-xs font-semibold ${
                        isLastManStanding ? 'text-red-400' : 'text-emerald-300/80'
                      }`}
                    >
                      {leftMetricLabel}
                    </span>
                  </div>
                  <div
                    data-testid="hud-countdown"
                    className={`mt-1 font-display text-[1.95rem] sm:text-[2.6rem] font-extrabold leading-none tabular-nums tracking-tight ${
                      isLastManStanding ? 'text-red-300' : 'text-white'
                    }`}
                  >
                    {formatCountdown(activeCountdownMs)}
                  </div>
                </div>

                <div className="px-3.5 sm:px-4 py-2.5 sm:py-3 flex flex-col justify-between">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] sm:text-xs font-medium text-slate-400">
                      {isLastManStanding ? 'Live radar' : 'Next ping'}
                    </span>
                    <span
                      className={`font-mono text-xs sm:text-sm font-bold tabular-nums ${
                        isLastManStanding ? 'text-red-400' : 'text-emerald-300'
                      }`}
                    >
                      {isLastManStanding
                        ? 'ALL LIVE'
                        : nextPingMs !== null
                        ? formatCountdown(nextPingMs)
                        : 'Off'}
                    </span>
                  </div>

                  <div className="h-1.5 w-full rounded-full bg-white/[0.1] overflow-hidden my-1.5 sm:my-2">
                    <div
                      className={`h-full rounded-full transition-all duration-500 ${
                        isLastManStanding ? 'bg-red-400 animate-pulse' : 'bg-emerald-400'
                      }`}
                      style={{ width: `${isLastManStanding ? 100 : Math.round(pingProgress * 100)}%` }}
                    />
                  </div>

                  <div className="text-[11px] text-slate-400 truncate tabular-nums">
                    {zoneSubtext}
                  </div>
                </div>
              </div>

              {/* Bottom Runners Left Progress Bar */}
              <div className="px-3.5 sm:px-4 py-2 border-t border-white/[0.07] bg-[#080B12]/60 flex items-center gap-3">
                <span className="text-[11px] sm:text-xs font-medium text-slate-400 shrink-0">
                  Runners left
                </span>
                <div className="flex-1 h-1.5 rounded-full bg-white/[0.12] overflow-hidden">
                  <div
                    className="h-full rounded-full bg-emerald-400 transition-all duration-300"
                    style={{ width: `${runnersProgressPct}%` }}
                  />
                </div>
                <span className="text-[11px] sm:text-xs font-bold text-white tabular-nums shrink-0">
                  {activeRunnersCount} of {totalRunners}
                </span>
              </div>
            </div>

            {/* Offline Syncing Indicator & Compass Recenter Row */}
            <div className="flex items-start justify-between gap-2">
              <div>
                {(!isOnline || offlineQueueCount > 0) && (
                  <div
                    role="status"
                    className="pointer-events-auto min-h-[36px] px-3 rounded-full bg-amber-500/20 backdrop-blur-md border border-amber-400/50 text-amber-200 text-xs font-bold inline-flex items-center gap-1.5"
                  >
                    <WifiOff className="w-3.5 h-3.5" />
                    <span>{!isOnline ? 'Offline' : `Syncing (${offlineQueueCount})`}</span>
                  </div>
                )}
              </div>

              <motion.button
                whileTap={{ scale: 0.9 }}
                type="button"
                onClick={() => setRecenterSignal((n) => n + 1)}
                aria-label="Recenter map on my GPS"
                className="pointer-events-auto w-10 h-10 sm:w-11 sm:h-11 rounded-full bg-[#0B0E17]/92 backdrop-blur-xl border border-emerald-500/25 shadow-xl flex flex-col items-center justify-center text-white hover:bg-[#141A29] transition-colors"
              >
                <span
                  aria-hidden="true"
                  className="w-0 h-0 border-l-[4px] border-l-transparent border-r-[4px] border-r-transparent border-b-[6px] border-b-emerald-400 mb-0.5"
                />
                <span className="text-[10px] font-extrabold leading-none tracking-tight">N</span>
              </motion.button>
            </div>

            {/* Infection Last Man Standing Live-Reveal Banner */}
            <AnimatePresence>
              {isLastManStanding && room.phase === 'hunt' && (
                <motion.div
                  data-testid="lms-active-banner"
                  initial={{ opacity: 0, y: -8, scale: 0.97 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: -8, scale: 0.97 }}
                  className="pointer-events-auto rounded-2xl bg-[#1A0B10]/94 border border-red-400/55 backdrop-blur-xl px-3.5 py-2 shadow-2xl flex items-center justify-between gap-2.5"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <span
                      aria-hidden="true"
                      className="w-2.5 h-2.5 rounded-full bg-red-400 animate-pulse shrink-0"
                    />
                    <span className="text-[11px] sm:text-xs font-extrabold text-red-200 tracking-wide truncate">
                      {role === 'runner'
                        ? 'LAST SURVIVOR · ALL LIVE'
                        : 'LAST STANDING · ALL LIVE'}
                    </span>
                  </div>
                  <span className="text-[10px] font-mono font-bold text-red-300 uppercase shrink-0">
                    Final Hunt
                  </span>
                </motion.div>
              )}
            </AnimatePresence>

            {/* Two-Stage Out-of-Bounds Countdown & Exposure Banner */}
            <AnimatePresence>
              {role === 'runner' && oobEval.status !== 'inside' && (
                <motion.div
                  data-testid="oob-warning-banner"
                  data-oob-stage={oobEval.status}
                  initial={{ opacity: 0, y: -10, scale: 0.96 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: -10, scale: 0.96 }}
                  className={`pointer-events-auto rounded-2xl px-4 py-2.5 shadow-2xl flex items-center justify-between gap-3 border ${
                    oobEval.status === 'exposed'
                      ? 'bg-red-600/95 border-red-300/65'
                      : 'bg-amber-500/95 border-amber-200/65'
                  }`}
                >
                  <div className="flex items-center gap-2.5">
                    <AlertTriangle
                      className={`w-5 h-5 shrink-0 ${
                        oobEval.status === 'exposed' ? 'text-white' : 'text-[#08090E]'
                      }`}
                    />
                    <div
                      className={`text-xs font-bold leading-snug ${
                        oobEval.status === 'exposed' ? 'text-white' : 'text-[#08090E]'
                      }`}
                    >
                      {oobEval.status === 'exposed'
                        ? 'LIVE GPS EXPOSED TO HUNTERS — RETURN OR ELIMINATED!'
                        : 'OUT OF BOUNDS — RETURN BEFORE GPS IS EXPOSED!'}
                    </div>
                  </div>
                  <div
                    className={`font-mono text-base font-extrabold tabular-nums shrink-0 ${
                      oobEval.status === 'exposed' ? 'text-white' : 'text-[#08090E]'
                    }`}
                  >
                    {oobEval.status === 'exposed'
                      ? formatCountdown(oobEval.secondsUntilEliminated * 1000)
                      : `${oobEval.secondsUntilExposed}s`}
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        </div>
      )}

      {/* Full-Screen Radio View (Team & Global Text Radio) */}
      <AnimatePresence>
        {activeTab === 'radio' && (
          <RadioView
            room={room}
            viewer={viewer}
            nowMs={nowMs}
            stealthHaptic={stealthHaptic}
            onToggleStealthHaptic={onToggleStealthHaptic}
            onBackToMap={() => setActiveTab('map')}
            onSendText={onSendText}
          />
        )}
      </AnimatePresence>

      {/* Unified Bottom Stack: Map Controls + Status/Radio Card + Primary Navigation Dock
          Keeping both inside one single flex-column container guarantees zero overlap
          on 9:16 mobile viewports and iOS notched safe-area insets. */}
      <div className="pointer-events-none fixed bottom-0 inset-x-0 z-40 px-3 sm:px-4 pb-safe">
        <div className="max-w-lg mx-auto flex flex-col gap-2 sm:gap-3">
          {activeTab === 'map' && (
            <div data-testid="map-bottom-hud" className="flex flex-col gap-2">
              {/* Left & Right Floating Circular Action Buttons */}
              <div className="flex items-end justify-between">
                <div className="flex flex-col gap-2 pointer-events-auto">
                  <motion.button
                    whileTap={{ scale: 0.9 }}
                    type="button"
                    onClick={() => onSetPocketMode(true)}
                    aria-label="Enable Pocket Battery-Saver Mode"
                    className="w-11 h-11 sm:w-12 sm:h-12 rounded-full bg-[#0B0E17]/92 border border-emerald-500/25 text-white hover:bg-[#141A29] backdrop-blur-xl shadow-xl flex items-center justify-center transition-colors"
                  >
                    <Moon className="w-5 h-5 text-emerald-300" />
                  </motion.button>
                  <motion.button
                    whileTap={{ scale: 0.9 }}
                    type="button"
                    onClick={handleToggleFlashlight}
                    aria-label={
                      flashlightMode === 'off' ? 'Turn on Flashlight' : 'Turn off Flashlight'
                    }
                    className={`w-11 h-11 sm:w-12 sm:h-12 rounded-full backdrop-blur-xl border shadow-xl flex items-center justify-center transition-colors ${
                      flashlightMode !== 'off'
                        ? 'bg-emerald-400 border-emerald-300 text-[#08090E]'
                        : 'bg-[#0B0E17]/92 border-emerald-500/25 text-white hover:bg-[#141A29]'
                    }`}
                  >
                    <Flashlight className="w-5 h-5" />
                  </motion.button>
                </div>

                <div className="flex flex-col items-center gap-2 pointer-events-auto">
                  <motion.button
                    whileTap={{ scale: 0.9 }}
                    type="button"
                    onClick={onToggleStealthHaptic}
                    aria-label={
                      stealthHaptic ? 'Disable Stealth Haptic Mode' : 'Enable Stealth Haptic Mode'
                    }
                    className={`w-11 h-11 sm:w-12 sm:h-12 rounded-full backdrop-blur-xl border shadow-xl flex items-center justify-center transition-colors ${
                      stealthHaptic
                        ? 'bg-emerald-500 border-emerald-300 text-[#08090E]'
                        : 'bg-[#0B0E17]/92 border-emerald-500/25 text-white hover:bg-[#141A29]'
                    }`}
                  >
                    {stealthHaptic ? (
                      <Vibrate className="w-5 h-5" />
                    ) : (
                      <Volume2 className="w-5 h-5" />
                    )}
                  </motion.button>
                </div>
              </div>

              {/* Latest Radio Message Preview + Contextual Status / Slide-to-Tag Card */}
              <div
                data-testid="map-status-card"
                className="pointer-events-auto rounded-[22px] bg-[#0B0E17]/94 backdrop-blur-xl border border-emerald-500/20 p-2 sm:p-2.5 shadow-2xl space-y-2"
              >
                <button
                  type="button"
                  data-testid="radio-preview-row"
                  onClick={() => setActiveTab('radio')}
                  className="w-full min-h-[36px] px-2.5 flex items-center justify-between gap-2 text-left rounded-xl hover:bg-white/[0.04] transition-colors"
                >
                  <div className="flex items-center gap-2 min-w-0 text-xs sm:text-sm">
                    <Radio className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                    {previewSender && (
                      <span className="font-bold text-white shrink-0">{previewSender}</span>
                    )}
                    <span className="text-slate-300 truncate">{previewBody}</span>
                  </div>
                  <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
                </button>

                {isHeadStart && role === 'runner' && (
                  <div
                    data-testid="headstart-status-banner"
                    className="rounded-[16px] bg-emerald-500/15 border border-emerald-400/35 px-4 py-2.5 text-center"
                  >
                    <div className="text-sm sm:text-base font-bold text-emerald-300">
                      Run &amp; hide now
                    </div>
                    <div className="text-xs text-emerald-200/80 tabular-nums mt-0.5">
                      Hunters release in {formatCountdown(activeCountdownMs)}
                    </div>
                  </div>
                )}

                {role === 'runner' && room.phase === 'hunt' && (
                  <SlideToConfirm
                    label="Slide to Confirm: I Got Tagged"
                    confirmedLabel="Tag Reported"
                    accent="crimson"
                    onConfirm={onRunnerGotTagged}
                    ariaLabel="Slide to confirm I Got Tagged"
                  />
                )}

                {role === 'spectator' && (
                  <div className="rounded-[16px] bg-[#131927] border border-white/[0.08] px-4 py-2 text-center text-xs text-slate-300">
                    <strong className="text-emerald-300">Spectator Mode</strong> ·{' '}
                    {room.settings.spectatorAccess === 'live'
                      ? 'Viewing all players live'
                      : room.settings.spectatorAccess === 'delayed_1m'
                      ? 'Viewing positions on 1-minute delay'
                      : 'Map feed disabled by host'}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Bottom Floating Navigation Dock: Map | Radio Pill + Circular More (...) Button */}
          <div data-testid="bottom-nav-dock" className="flex items-center gap-2.5 sm:gap-3">
            <nav
              aria-label="Primary game navigation"
              className="pointer-events-auto flex-1 rounded-full bg-[#0B0E17]/96 backdrop-blur-xl border border-emerald-500/20 p-1.5 grid grid-cols-2 gap-1 shadow-2xl"
            >
              <button
                type="button"
                data-testid="nav-map-tab"
                onClick={() => setActiveTab('map')}
                aria-current={activeTab === 'map' ? 'page' : undefined}
                className={`min-h-[46px] rounded-full flex flex-col items-center justify-center gap-0.5 transition-colors ${
                  activeTab === 'map'
                    ? 'bg-emerald-500/20 border border-emerald-400/35 text-emerald-300'
                    : 'text-slate-400 hover:text-white border border-transparent'
                }`}
              >
                <MapIcon className="w-5 h-5" />
                <span className="text-[11px] font-bold leading-none">Map</span>
              </button>

              <button
                type="button"
                data-testid="nav-radio-tab"
                onClick={() => setActiveTab('radio')}
                aria-current={activeTab === 'radio' ? 'page' : undefined}
                className={`relative min-h-[46px] rounded-full flex flex-col items-center justify-center gap-0.5 transition-colors ${
                  activeTab === 'radio'
                    ? 'bg-emerald-500/20 border border-emerald-400/35 text-emerald-300'
                    : 'text-slate-400 hover:text-white border border-transparent'
                }`}
              >
                <div className="relative">
                  <Radio className="w-5 h-5" />
                  {unreadChatCount > 0 && activeTab !== 'radio' && (
                    <span
                      data-testid="radio-unread-badge"
                      className="absolute -top-1.5 -right-3 min-w-[18px] h-[18px] px-1 rounded-full bg-emerald-400 text-[#08090E] text-[10px] font-extrabold flex items-center justify-center tabular-nums shadow"
                    >
                      {unreadChatCount}
                    </span>
                  )}
                </div>
                <span className="text-[11px] font-bold leading-none">Radio</span>
              </button>
            </nav>

            <motion.button
              whileTap={{ scale: 0.92 }}
              type="button"
              data-testid="nav-more-btn"
              onClick={onOpenMoreMenu}
              aria-label="Open Controls and Get Help"
              className="pointer-events-auto w-[58px] h-[58px] rounded-full bg-[#0B0E17]/96 hover:bg-[#141A29] backdrop-blur-xl border border-emerald-500/20 shadow-2xl flex items-center justify-center text-emerald-300 shrink-0 transition-colors"
            >
              <MoreHorizontal className="w-6 h-6" />
            </motion.button>
          </div>
        </div>
      </div>

      {/* Emergency Pause Freeze Overlay */}
      {room.phase === 'emergency_pause' && room.emergency?.active && (
        <div
          className="fixed inset-x-0 bottom-0 z-50 p-4 pb-safe bg-gradient-to-t from-[#08090E] via-[#08090E]/95 to-transparent"
          role="alertdialog"
          aria-label="Emergency Game Pause"
        >
          <div className="max-w-md mx-auto rounded-3xl bg-[#130D14] border-2 border-red-500/80 p-5 shadow-2xl">
            <div className="flex items-center gap-3">
              <ShieldAlert className="w-7 h-7 text-red-400 shrink-0" />
              <div>
                <h2 className="text-base font-extrabold text-white">
                  GAME PAUSED — EMERGENCY ALERT
                </h2>
                <p className="text-xs text-red-200">
                  {room.emergency.triggeredByName} requested help · Live GPS pinned on map
                </p>
              </div>
            </div>
            <div className="mt-3 rounded-xl bg-black/50 p-3 font-mono text-xs text-amber-200 tabular-nums">
              {room.emergency.address || 'Exact Coordinates'}: {room.emergency.lat.toFixed(5)},{' '}
              {room.emergency.lng.toFixed(5)}
            </div>
            {(room.emergency.triggeredById === viewerId || isHost) && (
              <button
                type="button"
                onClick={onResolveEmergency}
                className="mt-4 w-full min-h-[48px] rounded-2xl bg-emerald-500 hover:bg-emerald-400 text-[#08090E] font-bold text-sm"
              >
                {room.emergency.triggeredById === viewerId
                  ? "I'm OK — Resume Game"
                  : 'Host Resume Game'}
              </button>
            )}
          </div>
        </div>
      )}

      {/* Screen-Torch High-Brightness White Fallback */}
      {flashlightMode === 'screen' && (
        <div
          onClick={() => setFlashlightMode('off')}
          role="dialog"
          aria-label="Screen Flashlight Active"
          className="fixed inset-0 z-[75] bg-white text-[#08090E] flex flex-col items-center justify-end p-8 pb-safe cursor-pointer"
        >
          <button
            type="button"
            onClick={() => setFlashlightMode('off')}
            className="min-h-[52px] px-8 rounded-2xl bg-[#08090E] text-white font-bold text-sm shadow-2xl"
          >
            Tap Anywhere to Turn Off Flashlight
          </button>
        </div>
      )}

      {/* Pocket Battery-Saver Mode Overlay */}
      {pocketModeOpen && (
        <PocketModeOverlay
          countdownLabel={formatCountdown(activeCountdownMs)}
          phaseLabel={leftMetricLabel.toUpperCase()}
          role={role}
          oobStatus={oobEval.status}
          oobSecondsUntilExposed={oobEval.secondsUntilExposed}
          oobSecondsLeft={oobEval.secondsUntilEliminated}
          onUnlock={() => onSetPocketMode(false)}
        />
      )}
    </div>
  );
};
