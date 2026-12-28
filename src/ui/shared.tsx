/** Small interface parts shared by the studio's panels and dialogs. */
import type { ComponentChildren } from 'preact';
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';

export function CommitInput(props: { class: string; type: 'text' | 'number'; step?: number | string; 'aria-label'?: string; value: string | number; onCommit: (text: string) => void }) {
  const { value, onCommit } = props;
  const box = useRef<HTMLInputElement>(null);
  useLayoutEffect(() => {
    const input = box.current;
    if (input && document.activeElement !== input && input.value !== String(value)) input.value = String(value);
  });
  return props.type === 'number' ? (
    <input ref={box} class={props.class} type="number" step={props.step ?? 'any'} aria-label={props['aria-label']} onChange={(e) => onCommit(e.currentTarget.value)} />
  ) : (
    <input ref={box} class={props.class} type="text" aria-label={props['aria-label']} onChange={(e) => onCommit(e.currentTarget.value)} />
  );
}

export interface SegmentChoice<T extends string> {
  readonly value: T;
  readonly label: string;
}

export function Segmented<T extends string>({
  value,
  choices,
  onChange,
  label,
  small = true,
}: {
  value: T;
  choices: readonly SegmentChoice<T>[];
  onChange: (value: T) => void;
  label: string;
  small?: boolean;
}) {
  return (
    <div class={`segmented${small ? ' segmented-small' : ''}`} role="radiogroup" aria-label={label}>
      {choices.map((choice) => (
        <button key={choice.value} type="button" role="radio" aria-checked={choice.value === value} class={choice.value === value ? 'is-active' : ''} onClick={() => onChange(choice.value)}>
          {choice.label}
        </button>
      ))}
    </div>
  );
}

export function startDrag(event: PointerEvent, surface: HTMLElement, onMove: (x: number, y: number, event: PointerEvent) => void, onEnd?: () => void): void {
  if (event.button !== 0) return;
  event.preventDefault();
  const target = event.currentTarget as HTMLElement;
  target.setPointerCapture?.(event.pointerId);
  const report = (e: PointerEvent) => {
    const rect = surface.getBoundingClientRect();
    onMove((e.clientX - rect.left) / (rect.width || 1), (e.clientY - rect.top) / (rect.height || 1), e);
  };
  const finish = () => {
    target.removeEventListener('pointermove', report);
    target.removeEventListener('pointerup', finish);
    target.removeEventListener('pointercancel', finish);
    onEnd?.();
  };
  target.addEventListener('pointermove', report);
  target.addEventListener('pointerup', finish);
  target.addEventListener('pointercancel', finish);
}

/** Arrow-key nudging for draggable handles: 1 unit, or 10 with Shift. */
export function nudge(event: KeyboardEvent): { dx: number; dy: number } | null {
  const step = event.shiftKey ? 10 : 1;
  switch (event.key) {
    case 'ArrowLeft':
      return { dx: -step, dy: 0 };
    case 'ArrowRight':
      return { dx: step, dy: 0 };
    case 'ArrowUp':
      return { dx: 0, dy: -step };
    case 'ArrowDown':
      return { dx: 0, dy: step };
    default:
      return null;
  }
}

export const clamp = (value: number, min: number, max: number): number => Math.min(max, Math.max(min, value));

/** A button for something that cannot be taken back: the first click asks, the second does it. */
export function Sure({
  children,
  sure,
  onConfirm,
  class: classes = 'button button-small',
  testId,
  disabled,
}: {
  children: ComponentChildren;
  sure: string;
  onConfirm: () => void;
  class?: string;
  testId?: string;
  disabled?: boolean;
}) {
  const [armed, setArmed] = useState(false);
  useEffect(() => {
    if (!armed) return;
    const timer = setTimeout(() => setArmed(false), 5000);
    return () => clearTimeout(timer);
  }, [armed]);
  return (
    <button
      type="button"
      class={`${classes}${armed ? ' button-danger' : ''}`}
      disabled={disabled}
      onClick={() => {
        if (!armed) setArmed(true);
        else {
          setArmed(false);
          onConfirm();
        }
      }}
      onBlur={() => setArmed(false)}
      data-testid={testId}
    >
      {armed ? sure : children}
    </button>
  );
}
