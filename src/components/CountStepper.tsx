import type { ChangeEvent, ReactNode } from 'react';
import { Minus, Plus } from 'lucide-react';

interface CountStepperProps {
  icon: ReactNode;
  value: number;
  min: number;
  max: number;
  label: string;
  onChange: (next: number) => void;
  compact?: boolean;
}

export function CountStepper({
  icon,
  value,
  min,
  max,
  label,
  onChange,
  compact = false,
}: CountStepperProps) {
  const clamp = (n: number) => Math.min(max, Math.max(min, Math.round(n)));

  const handleInput = (e: ChangeEvent<HTMLInputElement>) => {
    const raw = e.target.value.replace(/[^\d]/g, '');
    if (raw === '') {
      onChange(min);
      return;
    }
    onChange(clamp(Number(raw)));
  };

  const buttonSize = compact ? 'h-7 w-7' : 'h-8 w-8';

  return (
    <div
      className="inline-flex items-center gap-0.5 shrink-0 select-none"
      role="group"
      aria-label={label}
      title={label}
    >
      <span className="inline-flex items-center justify-center text-neutral-400 mr-1" aria-hidden="true">
        {icon}
      </span>
      <button
        type="button"
        onClick={() => onChange(clamp(value - 1))}
        disabled={value <= min}
        aria-label={`Decrease ${label}`}
        className={`${buttonSize} inline-flex items-center justify-center rounded-lg text-neutral-400 hover:bg-neutral-900 hover:text-white active:scale-95 disabled:opacity-25 disabled:pointer-events-none transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/30 cursor-pointer`}
      >
        <Minus className="w-3.5 h-3.5" strokeWidth={2} />
      </button>
      <input
        type="text"
        inputMode="numeric"
        pattern="[0-9]*"
        value={value}
        onChange={handleInput}
        aria-label={label}
        className="w-6 text-center bg-transparent font-mono text-[13px] font-medium tabular-nums text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-white/30 rounded"
      />
      <button
        type="button"
        onClick={() => onChange(clamp(value + 1))}
        disabled={value >= max}
        aria-label={`Increase ${label}`}
        className={`${buttonSize} inline-flex items-center justify-center rounded-lg text-neutral-400 hover:bg-neutral-900 hover:text-white active:scale-95 disabled:opacity-25 disabled:pointer-events-none transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/30 cursor-pointer`}
      >
        <Plus className="w-3.5 h-3.5" strokeWidth={2} />
      </button>
    </div>
  );
}
