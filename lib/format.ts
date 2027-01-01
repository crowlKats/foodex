// Fine-grained metric units where fractional display is noise (e.g. 167 g, not
// 166.7 g). Count-based units like pcs/clove/slice are deliberately excluded:
// they can be genuinely fractional (0.25 pcs of nutmeg, half a clove).
const WHOLE_UNITS = new Set([
  "g",
  "mg",
  "ml",
  "cl",
  "dl",
  "mm",
]);

/**
 * Units you count out rather than measure. Scaling a 4-serving recipe to 6
 * genuinely wants one and a half onions, but "1.5 onion" reads like a bug, so
 * these render as vulgar fractions instead. Includes the empty unit, which is
 * how bare countables ("1 yellow onion", "3 garlic cloves") are stored.
 */
const COUNT_UNITS = new Set([
  "",
  "pcs",
  "slice",
  "clove",
  "bunch",
  "sprig",
  "pinch",
  "dash",
]);

/** Spoons and cups are marked in fractions, so they read as fractions too. */
const SPOON_UNITS = new Set(["tsp", "tbsp", "cup"]);

/** Fractions worth a glyph, and the tolerance for matching them. */
const VULGAR_FRACTIONS: [value: number, glyph: string][] = [
  [1 / 8, "⅛"],
  [1 / 4, "¼"],
  [1 / 3, "⅓"],
  [1 / 2, "½"],
  [2 / 3, "⅔"],
  [3 / 4, "¾"],
];
const FRACTION_TOLERANCE = 0.02;

function formatCountable(n: number): string {
  if (n <= 0) return String(Math.round(n * 100) / 100);
  const whole = Math.floor(n);
  const frac = n - whole;
  if (frac < FRACTION_TOLERANCE) return String(whole);
  for (const [value, glyph] of VULGAR_FRACTIONS) {
    if (Math.abs(frac - value) < FRACTION_TOLERANCE) {
      return whole > 0 ? `${whole}${glyph}` : glyph;
    }
  }
  return String(Math.round(n * 100) / 100);
}

/**
 * Format a numeric amount for display; never shows unnecessary trailing zeros.
 * Rounds to 2 decimal places max. Fine-grained metric units (g, ml…) round by
 * magnitude: integer at 10+, 1 decimal under 10, 2 decimals under 1, so small
 * amounts like 0.7 g or 0.25 ml keep their precision instead of collapsing to 0/1.
 * Countable units, spoons and cups get vulgar fractions: 1.5 onion renders as 1½.
 * For amounts a scale factor or unit conversion produced, use formatScaledAmount.
 */
export function formatAmount(n: number, unit?: string): string {
  if (unit && WHOLE_UNITS.has(unit)) {
    const abs = Math.abs(n);
    const decimals = abs < 1 ? 2 : abs < 10 ? 1 : 0;
    const factor = 10 ** decimals;
    return String(Math.round(n * factor) / factor);
  }
  // Only when the unit is known; an omitted unit could be anything.
  if (
    unit !== undefined && (COUNT_UNITS.has(unit) || SPOON_UNITS.has(unit))
  ) {
    return formatCountable(n);
  }
  const rounded = Math.round(n * 100) / 100;
  return String(rounded);
}

/** `[below, step]`: amounts under `below` round to a multiple of `step`. */
type RoundingSteps = [below: number, step: number][];

// Each step is a few percent of the amount at most, and every boundary is a
// multiple of the steps on both sides of it, so a larger amount never rounds
// to less than a smaller one.
const GRAM_STEPS: RoundingSteps = [
  [1, 0.01],
  [5, 0.1],
  [10, 0.5],
  [100, 1],
  [500, 5],
  [2500, 10],
  [Infinity, 50],
];
// Coarser than weight: a measuring jug is read by eye, a scale is not.
const ML_STEPS: RoundingSteps = [
  [1, 0.01],
  [5, 0.1],
  [10, 0.5],
  [50, 1],
  [250, 5],
  [500, 10],
  [1000, 25],
  [Infinity, 50],
];
const OZ_STEPS: RoundingSteps = [[1, 0.01], [10, 0.1], [Infinity, 0.5]];
const FL_OZ_STEPS: RoundingSteps = [[1, 0.01], [5, 0.25], [Infinity, 0.5]];
const LB_STEPS: RoundingSteps = [[1, 0.01], [5, 0.05], [Infinity, 0.1]];

/** Steps per measured unit; `per` is how many of the steps' unit it holds. */
const MEASURED_STEPS: Record<string, { steps: RoundingSteps; per: number }> = {
  mg: { steps: GRAM_STEPS, per: 1 },
  g: { steps: GRAM_STEPS, per: 1 },
  kg: { steps: GRAM_STEPS, per: 1000 },
  ml: { steps: ML_STEPS, per: 1 },
  cl: { steps: ML_STEPS, per: 10 },
  dl: { steps: ML_STEPS, per: 100 },
  l: { steps: ML_STEPS, per: 1000 },
  oz: { steps: OZ_STEPS, per: 1 },
  "fl oz": { steps: FL_OZ_STEPS, per: 1 },
  lb: { steps: LB_STEPS, per: 1 },
};

/** Lengths keep their precision: a 1.5 cm dice isn't a 2 cm dice. */
const LENGTH_UNITS = new Set(["mm", "cm", "inch"]);

/** Nearest quantity you can count or spoon out; coarser as it grows. */
function roundToFraction(n: number, unit: string): number {
  // Cups are big enough that a quarter still matters in the larger amounts.
  const [halvesFrom, wholesFrom] = unit === "cup" ? [10, 20] : [3, 10];
  if (n >= wholesFrom) return Math.round(n);
  if (n >= halvesFrom) return Math.round(n * 2) / 2;
  const whole = Math.floor(n);
  const candidates = [0, 1 / 4, 1 / 3, 1 / 2, 2 / 3, 3 / 4, 1];
  // An eighth is only worth measuring on its own, and nothing rounds to zero.
  if (whole === 0) candidates[0] = 1 / 8;
  const frac = n - whole;
  return whole +
    candidates.reduce((best, c) =>
      Math.abs(c - frac) < Math.abs(best - frac) ? c : best
    );
}

/**
 * Format an amount that scaling or unit conversion produced, rounded to
 * something you can actually measure: 988 ml → 1000, 4.12 tbsp → 4. The step
 * depends on the unit and grows with the amount. Display only: never feed the
 * result back into math, and use formatAmount for amounts someone typed in.
 */
export function formatScaledAmount(n: number, unit: string): string {
  if (!(n > 0) || LENGTH_UNITS.has(unit)) return formatAmount(n, unit);
  const measured = MEASURED_STEPS[unit];
  if (measured) {
    const inStepUnit = n * measured.per;
    const step = measured.steps.find(([below]) => inStepUnit < below)![1];
    const rounded = Math.round(inStepUnit / step) * step / measured.per;
    // Too small for even the finest step: leave it rather than show 0.
    if (rounded === 0) return formatAmount(n, unit);
    // Strips float noise; three decimals keep 0.125 l intact.
    return String(Math.round(rounded * 1000) / 1000);
  }
  // Counts, spoons, cups, and free-form units ("can", "small"), which count.
  if (n < 0.1) return formatAmount(n, unit);
  return formatCountable(roundToFraction(n, unit));
}

/** Format a currency value: always 2 decimal places, no trailing-zero issue. */
export function formatCurrency(n: number): string {
  return n.toFixed(2);
}

/**
 * Clean a number for use in an input field value: strips trailing .0 but
 * preserves meaningful decimals like .5.
 */
export function formatInputValue(n: number | null | undefined): string {
  if (n == null) return "";
  const v = Number(n);
  if (v % 1 === 0) return v.toFixed(0);
  return String(v);
}
