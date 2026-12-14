'use client';
import { useRef, useState, useEffect, useCallback, type ChangeEvent, type KeyboardEvent } from 'react';

export interface UnitsStepperProps {
  /** Current value */
  value: number;
  /** Called when value changes */
  onChange: (value: number) => void;
  /** Minimum allowed value */
  min: number;
  /** Maximum allowed value */
  max: number;
  /** Label for the stepper */
  label: string;
  /** ID for the input element */
  id: string;
  /** Whether the stepper is disabled */
  disabled?: boolean;
  /** Optional help text explaining the limits */
  helpText?: string;
}

const LONG_PRESS_THRESHOLD = 500; // ms before acceleration starts
const REPEAT_INTERVAL = 100; // ms between repeats
const ACCELERATION_INTERVAL = 50; // ms between fast repeats after acceleration

/**
 * Units stepper with large buttons, long-press repeat with acceleration,
 * direct entry, and clear limit enforcement.
 */
export function UnitsStepper({ value, onChange, min, max, label, id, disabled, helpText }: UnitsStepperProps) {
  // What the person is typing; null means "show the value prop".
  const [draft, setDraft] = useState<string | null>(null);
  const displayValue = draft ?? String(value);
  const longPressTimerRef = useRef<NodeJS.Timeout | null>(null);
  const repeatTimerRef = useRef<NodeJS.Timeout | null>(null);

  // Update display when value prop changes externally

  const clamp = useCallback((val: number) => Math.max(min, Math.min(max, val)), [min, max]);

  // The repeat timers outlive the render that started them, so they read the value from a ref.
  const valueRef = useRef(value);
  useEffect(() => {
    valueRef.current = value;
  }, [value]);

  const clearTimers = useCallback(() => {
    if (longPressTimerRef.current) {
      clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
    if (repeatTimerRef.current) {
      clearInterval(repeatTimerRef.current);
      repeatTimerRef.current = null;
    }
  }, []);

  const step = (delta: 1 | -1) => {
    const next = clamp(valueRef.current + delta);
    if (next === valueRef.current) {
      clearTimers(); // at a limit
      return;
    }
    valueRef.current = next;
    setDraft(null);
    onChange(next);
  };

  /** One step from the current value. */
  const nudge = (delta: 1 | -1) => {
    valueRef.current = value;
    step(delta);
  };

  // Pointer events cover mouse, touch and pen once each, so a tap is never counted twice.
  const startRepeat = (delta: 1 | -1) => {
    if (disabled) return;
    clearTimers();
    nudge(delta);
    repeatTimerRef.current = setInterval(() => step(delta), REPEAT_INTERVAL);
    longPressTimerRef.current = setTimeout(() => {
      if (repeatTimerRef.current) clearInterval(repeatTimerRef.current);
      repeatTimerRef.current = setInterval(() => step(delta), ACCELERATION_INTERVAL);
    }, LONG_PRESS_THRESHOLD);
  };

  // Clean up on unmount
  useEffect(() => clearTimers, [clearTimers]);

  const handleInputChange = (e: ChangeEvent<HTMLInputElement>) => {
    const raw = e.target.value;
    setDraft(raw);
    
    // Parse as number
    const parsed = parseInt(raw.replace(/\D/g, ''), 10);
    if (!isNaN(parsed)) {
      onChange(clamp(parsed));
    }
  };

  const handleInputBlur = () => {
    if (draft === null) return;
    const parsed = parseInt(draft, 10);
    setDraft(null); // back to showing the value
    if (!isNaN(parsed) && clamp(parsed) !== value) onChange(clamp(parsed));
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      nudge(1);
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      nudge(-1);
    }
  };

  const canDecrement = value > min && !disabled;
  const canIncrement = value < max && !disabled;

  return (
    <div className="space-y-2">
      <label htmlFor={id} className="block text-sm font-medium">
        {label}
      </label>
      <div className="flex items-center gap-3">
        <button
          type="button"
          aria-label="Decrease units"
          disabled={!canDecrement}
          onPointerDown={(e) => {
            if (e.button === 0) startRepeat(-1);
          }}
          onPointerUp={clearTimers}
          onPointerLeave={clearTimers}
          onPointerCancel={clearTimers}
          // Keyboard activation (Enter or Space) arrives as a click with no pointer presses.
          onClick={(e) => {
            if (e.detail === 0) nudge(-1);
          }}
          className="size-12 min-h-[48px] min-w-[48px] rounded-lg border-2 border-neutral-400 text-2xl font-bold hover:bg-neutral-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-800 disabled:opacity-40 disabled:hover:bg-transparent active:bg-neutral-100"
        >
          −
        </button>
        <input
          id={id}
          type="text"
          inputMode="numeric"
          pattern="[0-9]*"
          value={displayValue}
          onChange={handleInputChange}
          onBlur={handleInputBlur}
          onKeyDown={handleKeyDown}
          disabled={disabled}
          aria-valuemin={min}
          aria-valuemax={max}
          aria-valuenow={value}
          className="h-12 w-24 rounded-lg border-2 border-neutral-400 text-center text-xl font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-800 disabled:opacity-60"
        />
        <button
          type="button"
          aria-label="Increase units"
          disabled={!canIncrement}
          onPointerDown={(e) => {
            if (e.button === 0) startRepeat(1);
          }}
          onPointerUp={clearTimers}
          onPointerLeave={clearTimers}
          onPointerCancel={clearTimers}
          // Keyboard activation (Enter or Space) arrives as a click with no pointer presses.
          onClick={(e) => {
            if (e.detail === 0) nudge(1);
          }}
          className="size-12 min-h-[48px] min-w-[48px] rounded-lg border-2 border-neutral-400 text-2xl font-bold hover:bg-neutral-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-800 disabled:opacity-40 disabled:hover:bg-transparent active:bg-neutral-100"
        >
          +
        </button>
      </div>
      <div className="text-sm text-neutral-700">
        {helpText && <p>{helpText}</p>}
        <p>
          Limits: {min.toLocaleString()} – {max.toLocaleString()} units
          {value >= max && <span className="ml-2 font-semibold text-amber-700">Maximum reached</span>}
          {value <= min && value === max && <span className="ml-2 font-semibold">Only {max} available</span>}
        </p>
      </div>
    </div>
  );
}
