import React from 'react';
import { motion } from 'motion/react';
import { Check, ChevronRight, X } from 'lucide-react';
import type { GameMode } from '../types/game';

export interface ModeMeta {
  id: GameMode;
  name: string;
  tagline: string;
  shortDesc: string;
  accentClass: string;
}

export const GAME_MODES: ModeMeta[] = [
  {
    id: 'classic',
    name: 'Classic',
    tagline: 'Hide, run, survive the clock.',
    shortDesc: 'Tagged Runners become Spectators. Outlast the countdown or clear the field.',
    accentClass: 'text-emerald-400',
  },
  {
    id: 'infection',
    name: 'Infection',
    tagline: 'Get tagged and join the hunt.',
    shortDesc: 'Every Runner caught immediately flips sides and hunts the remaining survivors.',
    accentClass: 'text-red-400',
  },
];

/**
 * Clean, zero-network SVG vector artwork for Classic and Infection modes.
 * Renders instantaneously on all mobile & desktop browsers without external image dependencies.
 */
export const GameModeArtwork: React.FC<{
  mode: GameMode;
  compact?: boolean;
  className?: string;
}> = ({ mode, compact = false, className = '' }) => {
  const uid = React.useId().replace(/:/g, '');

  if (mode === 'classic') {
    return (
      <svg
        viewBox="0 0 240 300"
        data-testid={`mode-artwork-${mode}`}
        aria-label="Classic mode tactical map illustration"
        role="img"
        className={`block select-none ${className}`}
      >
        <defs>
          <linearGradient id={`${uid}-bg`} x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#071B15" />
            <stop offset="52%" stopColor="#09101B" />
            <stop offset="100%" stopColor="#06080E" />
          </linearGradient>
          <radialGradient id={`${uid}-glow`} cx="50%" cy="42%" r="55%">
            <stop offset="0%" stopColor="#10B981" stopOpacity="0.28" />
            <stop offset="65%" stopColor="#10B981" stopOpacity="0.06" />
            <stop offset="100%" stopColor="#10B981" stopOpacity="0" />
          </radialGradient>
          <linearGradient id={`${uid}-sweep`} x1="15%" y1="15%" x2="85%" y2="65%">
            <stop offset="0%" stopColor="#34D399" stopOpacity="0.38" />
            <stop offset="100%" stopColor="#10B981" stopOpacity="0" />
          </linearGradient>
        </defs>

        <rect width="240" height="300" fill={`url(#${uid}-bg)`} />
        <rect width="240" height="300" fill={`url(#${uid}-glow)`} />

        {/* Architectural Street Grid */}
        <g stroke="#1E293B" strokeWidth="2" opacity="0.65" fill="none">
          <path d="M-10 52 L250 74" />
          <path d="M-10 128 L250 108" />
          <path d="M-10 194 L250 176" />
          <path d="M58 -10 L76 310" />
          <path d="M138 -10 L122 310" />
          <path d="M196 -10 L208 310" />
        </g>
        <path
          d="M-10 156 Q 95 140 250 92"
          stroke="#283548"
          strokeWidth="5"
          fill="none"
          opacity="0.7"
        />

        {/* Active Emerald Play Zone + Inner Shrink Ring */}
        <circle
          cx="120"
          cy="118"
          r="76"
          fill="#10B981"
          fillOpacity="0.09"
          stroke="#34D399"
          strokeWidth="2.5"
        />
        <circle
          cx="120"
          cy="118"
          r="48"
          fill="none"
          stroke="#F59E0B"
          strokeOpacity="0.55"
          strokeWidth="1.75"
          strokeDasharray="5 5"
        />

        {/* Radar Sweep Wedge */}
        <path d="M120 118 L120 42 A76 76 0 0 1 188 84 Z" fill={`url(#${uid}-sweep)`} />

        {/* Evasion Route Dashed Line */}
        <path
          d="M84 152 Q 108 122 146 92"
          fill="none"
          stroke="#34D399"
          strokeWidth="2.2"
          strokeDasharray="4 4"
          strokeLinecap="round"
        />

        {/* Cyan Radar Ping Snapshot */}
        <circle cx="110" cy="126" r="14" fill="none" stroke="#22D3EE" strokeOpacity="0.45" strokeWidth="1.6" />
        <circle cx="110" cy="126" r="4.5" fill="#22D3EE" stroke="#08090E" strokeWidth="1.8" />

        {/* Escaping Runner Beacon (Emerald) */}
        <circle cx="150" cy="88" r="16" fill="#10B981" fillOpacity="0.24" />
        <circle cx="150" cy="88" r="9.5" fill="#10B981" stroke="#FFFFFF" strokeWidth="2.4" />
        {!compact && (
          <text
            x="150"
            y="91.5"
            textAnchor="middle"
            fill="#06110D"
            fontSize="9.5"
            fontWeight="900"
            fontFamily="system-ui, sans-serif"
          >
            R
          </text>
        )}

        {/* Pursuing Hunter Beacon (Crimson) */}
        <circle cx="82" cy="154" r="14" fill="#EF4444" fillOpacity="0.22" />
        <circle cx="82" cy="154" r="8.5" fill="#EF4444" stroke="#08090E" strokeWidth="2.2" />
        {!compact && (
          <text
            x="82"
            y="157.2"
            textAnchor="middle"
            fill="#FFFFFF"
            fontSize="9"
            fontWeight="900"
            fontFamily="system-ui, sans-serif"
          >
            H
          </text>
        )}
      </svg>
    );
  }

  // Infection Mode Vector Illustration
  return (
    <svg
      viewBox="0 0 240 300"
      data-testid={`mode-artwork-${mode}`}
      aria-label="Infection mode pack pursuit illustration"
      role="img"
      className={`block select-none ${className}`}
    >
      <defs>
        <linearGradient id={`${uid}-inf-bg`} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#22090E" />
          <stop offset="54%" stopColor="#110B14" />
          <stop offset="100%" stopColor="#07080E" />
        </linearGradient>
        <radialGradient id={`${uid}-inf-glow`} cx="50%" cy="42%" r="56%">
          <stop offset="0%" stopColor="#EF4444" stopOpacity="0.30" />
          <stop offset="65%" stopColor="#EF4444" stopOpacity="0.07" />
          <stop offset="100%" stopColor="#EF4444" stopOpacity="0" />
        </radialGradient>
      </defs>

      <rect width="240" height="300" fill={`url(#${uid}-inf-bg)`} />
      <rect width="240" height="300" fill={`url(#${uid}-inf-glow)`} />

      {/* Tactical Street Grid */}
      <g stroke="#2A1822" strokeWidth="2" opacity="0.75" fill="none">
        <path d="M-10 58 L250 44" />
        <path d="M-10 124 L250 138" />
        <path d="M-10 190 L250 172" />
        <path d="M54 -10 L68 310" />
        <path d="M126 -10 L116 310" />
        <path d="M192 -10 L180 310" />
      </g>

      {/* Shrinking Last-Man-Standing Perimeter */}
      <circle
        cx="120"
        cy="118"
        r="76"
        fill="#EF4444"
        fillOpacity="0.07"
        stroke="#EF4444"
        strokeOpacity="0.7"
        strokeWidth="2.4"
      />
      <circle
        cx="120"
        cy="118"
        r="44"
        fill="none"
        stroke="#FCA5A5"
        strokeOpacity="0.35"
        strokeWidth="1.6"
        strokeDasharray="4 5"
      />

      {/* Converging Pack Pursuit Vectors toward Final Survivor */}
      <g stroke="#F87171" strokeWidth="2.2" strokeDasharray="4 4" strokeLinecap="round" opacity="0.8">
        <line x1="66" y1="78" x2="106" y2="108" />
        <line x1="176" y1="82" x2="134" y2="108" />
        <line x1="112" y1="174" x2="118" y2="134" />
      </g>

      {/* 3 Converging Hunter Pack Beacons */}
      {[
        { cx: 64, cy: 76 },
        { cx: 178, cy: 80 },
        { cx: 110, cy: 176 },
      ].map((pt, idx) => (
        <g key={idx}>
          <circle cx={pt.cx} cy={pt.cy} r="13" fill="#EF4444" fillOpacity="0.24" />
          <circle cx={pt.cx} cy={pt.cy} r="8" fill="#EF4444" stroke="#08090E" strokeWidth="2.2" />
          {!compact && (
            <text
              x={pt.cx}
              y={pt.cy + 3.2}
              textAnchor="middle"
              fill="#FFFFFF"
              fontSize="8.5"
              fontWeight="900"
              fontFamily="system-ui, sans-serif"
            >
              H
            </text>
          )}
        </g>
      ))}

      {/* Lone Final Survivor Beacon at Center (Gold-Ringed Emerald) */}
      <circle cx="120" cy="118" r="18" fill="#10B981" fillOpacity="0.25" />
      <circle cx="120" cy="118" r="10" fill="#10B981" stroke="#FBBF24" strokeWidth="2.6" />
      {!compact && (
        <text
          x="120"
          y="121.5"
          textAnchor="middle"
          fill="#06110D"
          fontSize="9.5"
          fontWeight="900"
          fontFamily="system-ui, sans-serif"
        >
          S
        </text>
      )}
    </svg>
  );
};

interface ModePickerSheetProps {
  selectedMode: GameMode;
  canEdit: boolean;
  onSelectMode: (mode: GameMode) => void;
  onOpenHowToPlay: () => void;
  onClose: () => void;
}

export const ModePickerSheet: React.FC<ModePickerSheetProps> = ({
  selectedMode,
  canEdit,
  onSelectMode,
  onOpenHowToPlay,
  onClose,
}) => {
  const activeMeta = GAME_MODES.find((m) => m.id === selectedMode) ?? GAME_MODES[0];

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.18 }}
      className="fixed inset-0 z-[70] bg-black/80 backdrop-blur-sm flex items-end sm:items-center justify-center sm:p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Change game mode"
    >
      <motion.div
        initial={{ y: 40, opacity: 0.9 }}
        animate={{ y: 0, opacity: 1 }}
        exit={{ y: 40, opacity: 0 }}
        transition={{ type: 'spring', stiffness: 420, damping: 34 }}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-lg max-h-[90dvh] overflow-y-auto no-scrollbar rounded-t-[28px] sm:rounded-[28px] bg-[#0E111A] border-t sm:border border-white/[0.1] pb-safe shadow-2xl"
      >
        <div className="w-10 h-1 rounded-full bg-white/15 mx-auto mt-3 sm:hidden" />

        <div className="px-4 sm:px-5 pt-4 pb-3 flex items-start justify-between gap-3">
          <div>
            <h2 className="font-display text-3xl font-extrabold tracking-tight text-white leading-none">
              Change the mode.
            </h2>
            <p className="text-xs sm:text-sm text-slate-400 mt-1.5">
              {canEdit
                ? 'Choose between Classic elimination or Infection pack hunt.'
                : 'Only the host can switch the active game mode.'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close mode picker"
            className="min-h-[44px] min-w-[44px] rounded-full bg-white/[0.06] hover:bg-white/[0.12] flex items-center justify-center text-slate-300 shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* 2-Card Responsive Grid (fits every mobile screen cleanly side-by-side) */}
        <div
          data-testid="mode-carousel"
          className="grid grid-cols-2 gap-3 sm:gap-4 px-4 sm:px-5 py-2"
        >
          {GAME_MODES.map((m) => {
            const active = selectedMode === m.id;
            return (
              <motion.button
                key={m.id}
                data-mode-card={m.id}
                whileTap={{ scale: 0.97 }}
                type="button"
                disabled={!canEdit}
                onClick={() => onSelectMode(m.id)}
                className={`relative rounded-[22px] overflow-hidden text-left border-2 transition-all bg-[#08090E] flex flex-col ${
                  active
                    ? 'border-emerald-400 ring-1 ring-emerald-400/50 shadow-[0_12px_32px_rgba(16,185,129,0.25)]'
                    : 'border-white/[0.1] hover:border-white/25 opacity-90 hover:opacity-100'
                }`}
              >
                <div className="relative h-[168px] sm:h-[208px] w-full overflow-hidden">
                  <GameModeArtwork mode={m.id} className="w-full h-full" />
                  <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#08090E] via-[#08090E]/20 to-transparent" />

                  {active && (
                    <div className="absolute top-2.5 right-2.5 w-7 h-7 sm:w-8 sm:h-8 rounded-full bg-emerald-400 text-[#08090E] flex items-center justify-center shadow-lg">
                      <Check className="w-4 h-4 stroke-[3]" />
                    </div>
                  )}
                </div>

                <div className="p-3 sm:p-4 pt-1.5 space-y-1 flex-1 flex flex-col justify-between bg-[#08090E]">
                  <div>
                    <div className="font-display text-2xl sm:text-3xl font-extrabold text-white leading-none">
                      {m.name}
                    </div>
                    <div className={`text-[11px] sm:text-xs font-bold mt-1 ${m.accentClass}`}>
                      {m.tagline}
                    </div>
                  </div>
                  <p className="text-[11px] sm:text-xs text-slate-300 leading-snug pt-1">
                    {m.shortDesc}
                  </p>
                </div>
              </motion.button>
            );
          })}
        </div>

        <div className="px-4 sm:px-5 pt-3 pb-4 space-y-2.5">
          <button
            type="button"
            onClick={() => {
              onClose();
              onOpenHowToPlay();
            }}
            className="w-full min-h-[44px] px-4 rounded-2xl bg-white/[0.04] hover:bg-white/[0.08] border border-white/[0.07] flex items-center justify-between text-sm font-semibold text-slate-200 transition-colors"
          >
            <span>How {activeMeta.name} plays</span>
            <ChevronRight className="w-4 h-4 text-emerald-400" />
          </button>

          <button
            type="button"
            onClick={onClose}
            className="w-full min-h-[50px] rounded-2xl bg-emerald-500 hover:bg-emerald-400 text-[#08090E] font-extrabold text-base transition-colors"
          >
            Done
          </button>
        </div>
      </motion.div>
    </motion.div>
  );
};
