import { useId } from "react";
import { ruleLabel, type LengthRule } from "../shared/model";
import { sfx } from "./sound";

// One- or two-handed seconds picker: a dual-thumb slider plus quick presets.
// Equal ends mean an exact rounded length; anything else is an inclusive range.
export const PRESETS = [
  { label: "5s or less", min: 1, max: 5 },
  { label: "5–10s", min: 5, max: 10 },
  { label: "10–15s", min: 10, max: 15 },
  { label: "15–30s", min: 15, max: 30 },
  { label: "Any length", min: 1, max: 30 },
] as const;

export function toRule(min: number, max: number): LengthRule {
  return min === max
    ? { kind: "exact", min: max, max }
    : { kind: "range", min, max };
}

export function LengthRange({
  rule,
  onChange,
}: {
  rule: LengthRule;
  onChange: (rule: LengthRule) => void;
}) {
  const id = useId();
  const lo =
      rule.kind === "exact" ? rule.max : rule.kind === "max" ? 1 : rule.min,
    hi = rule.max;
  const pct = (n: number) => ((n - 1) / 29) * 100;
  const set = (min: number, max: number) => {
    if (min !== lo || max !== hi) onChange(toRule(min, max));
  };
  const slide = (min: number, max: number) => {
    if (min !== lo || max !== hi) sfx("tick");
    set(min, max);
  };
  return (
    <fieldset className="length-range">
      <legend id={`${id}-legend`}>
        Clip length
        <output htmlFor={`${id}-lo ${id}-hi`}>{ruleLabel(rule)}</output>
      </legend>
      <div className="range-presets" role="group" aria-label="Length presets">
        {PRESETS.map((p) => (
          <button
            key={p.label}
            type="button"
            className={p.min === lo && p.max === hi ? "selected" : ""}
            aria-pressed={p.min === lo && p.max === hi}
            data-sfx="tick"
            onClick={() => set(p.min, p.max)}
          >
            {p.label}
          </button>
        ))}
      </div>
      <div
        className="range-track"
        style={
          {
            "--lo": `${pct(lo)}%`,
            "--hi": `${pct(hi)}%`,
          } as React.CSSProperties
        }
      >
        <input
          id={`${id}-lo`}
          type="range"
          min={1}
          max={30}
          step={1}
          value={lo}
          aria-label="Shortest clip, seconds"
          aria-valuetext={`${lo} seconds`}
          className={lo > 25 ? "on-top" : ""}
          onChange={(e) => {
            const v = Number(e.target.value);
            // Joined handles travel together as one exact length.
            slide(Math.min(v, hi), lo === hi && v > hi ? v : hi);
          }}
        />
        <input
          id={`${id}-hi`}
          type="range"
          min={1}
          max={30}
          step={1}
          value={hi}
          aria-label="Longest clip, seconds"
          aria-valuetext={`${hi} seconds`}
          onChange={(e) => {
            const v = Number(e.target.value);
            slide(lo === hi && v < lo ? v : lo, Math.max(v, lo));
          }}
        />
      </div>
      <div className="range-scale" aria-hidden="true">
        {[1, 5, 10, 15, 20, 25, 30].map((n) => (
          <span key={n} style={{ left: `${pct(n)}%` }}>
            {n}s
          </span>
        ))}
      </div>
      <small className="range-hint">
        Drag both handles together to pick one exact length.
      </small>
    </fieldset>
  );
}
