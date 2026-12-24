// Tonight's moon, worked out from the date alone: how far it has gone round from the sun, by the sun's and the moon's
// longest periodic terms (after Meeus, Astronomical Algorithms, chapter 47), which is right to about an hour of its month.
const sin = (degrees: number) => Math.sin((degrees * Math.PI) / 180);

/** How far the moon stands east of the sun, in degrees: 0 new, 90 at its first quarter, 180 full, 270 at its last. */
export function elongation(date: Date): number {
  // Days, then centuries, from noon of the first of January 2000 (terrestrial time runs a little over a minute ahead).
  const t = ((date.getTime() + 69_200) / 86_400_000 - 10_957.5) / 36_525;
  const D = 297.8501921 + 445267.1114034 * t - 0.0018819 * t * t, M = 357.5291092 + 35999.0502909 * t, m = 134.9633964 + 477198.8675055 * t + 0.0087414 * t * t, F = 93.272095 + 483202.0175233 * t;
  const moon = 6.288774 * sin(m) + 1.274027 * sin(2 * D - m) + 0.658314 * sin(2 * D) + 0.213618 * sin(2 * m) - 0.185116 * sin(M) - 0.114332 * sin(2 * F)
    + 0.058793 * sin(2 * D - 2 * m) + 0.057066 * sin(2 * D - M - m) + 0.053322 * sin(2 * D + m) + 0.045758 * sin(2 * D - M) - 0.040923 * sin(M - m) - 0.03472 * sin(D) - 0.030383 * sin(M + m);
  const sun = (1.914602 - 0.004817 * t) * sin(M) + 0.019993 * sin(2 * M) + 0.000289 * sin(3 * M);
  return (((D + moon - sun) % 360) + 360) % 360;
}

/** What the moon's shader is told: how far the edge of its light stands off its middle (-1 full, 1 new), which side is lit
 * (1 the right, as it waxes) and how much of it is. (Seen from the north; the south sees it the other way up.) */
export function phaseOf(date: Date): readonly [edge: number, side: number, lit: number] {
  const round = elongation(date), edge = Math.cos((round * Math.PI) / 180);
  return [edge, round < 180 ? 1 : -1, (1 - edge) / 2];
}

const NAMES = [["新月", "New moon"], ["蛾眉月", "Waxing crescent"], ["上弦月", "First quarter"], ["盈凸月", "Waxing gibbous"], ["滿月", "Full moon"], ["虧凸月", "Waning gibbous"], ["下弦月", "Last quarter"], ["殘月", "Waning crescent"]] as const;
/** Its name in Chinese and in English, and how much of it is lit. (New, full and the quarters are said for the day either side of them.) */
export function moonNow(date: Date) {
  const round = elongation(date), near = [0, 90, 180, 270, 360].findIndex((at) => Math.abs(round - at) < 7), [name, english] = NAMES[near >= 0 ? (near % 4) * 2 : Math.floor(round / 90) * 2 + 1];
  return { name, english, lit: phaseOf(date)[2] };
}
