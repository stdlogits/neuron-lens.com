// What every part of Daughter's page reads: whether its Chinese is shown in English, and the character under the pointer.
const KEY = "neuron-lens.daughter-english";

class Reading {
  /** The page's Chinese is in English. */
  english = $state(false);
  /** The character being looked at: it lights wherever else it stands, and the blossoms that fire on it lift. */
  letter = $state("");
  /** A character's reads are scored against every other's, so that what they all share drops out. */
  distinctive = $state(false);

  constructor() {
    try { this.english = localStorage.getItem(KEY) === "1"; } catch { /* storage blocked */ }
  }
  translate() {
    this.english = !this.english;
    try { localStorage.setItem(KEY, this.english ? "1" : "0"); } catch { /* storage blocked */ }
  }
}
export const reading = new Reading();
