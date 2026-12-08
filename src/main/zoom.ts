/**
 * The window's zoom moves by 10 % steps of 100 % (90, 100, 110, 120…), not
 * by Chromium's own levels (×1.2 per level, or 110, 125, 150…). A zoom
 * between steps goes to the next one: from 125 %, in is 130 %, out 120 %.
 * Between 50 % and 300 %.
 */
export function nextZoom(factor: number, step: 1 | -1): number {
  const tenths = Math.round(factor * 1000) / 100
  const next = (step > 0 ? Math.floor(tenths) + 1 : Math.ceil(tenths) - 1) / 10
  return Math.min(3, Math.max(0.5, next))
}
