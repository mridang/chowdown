/**
 * @packageDocumentation
 *
 * Display formatting for values shown to people. Data arrives in whatever case
 * the taxonomy stores it, such as "beans" or "Indian", so everything on screen
 * goes through these helpers to look consistent.
 */

/**
 * Turns the first letter into upper case and leaves the rest alone, so "beans"
 * becomes "Beans".
 *
 * @param text - the text to change
 * @returns the text with its first letter capitalized
 */
export function sentenceCase(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/**
 * Formats minutes as "35 min", "2 h" or "2 h 30".
 *
 * @param minutes - the length of time in whole minutes
 * @returns the length of time as a short label
 */
export function duration(minutes: number): string {
  if (minutes < 60) {
    return `${minutes} min`;
  }
  const rest = minutes % 60;
  return rest ? `${Math.floor(minutes / 60)} h ${rest}` : `${minutes / 60} h`;
}
