/** The sounds of a phone, made on the spot. Nothing plays before the visitor picks up or presses a key. */
let context: AudioContext | undefined;
let muted = false;

export const setMuted = (value: boolean) => {
  muted = value;
  if (muted) speechSynthesis?.cancel();
};

function audio(): AudioContext | undefined {
  if (muted) return undefined;
  context ??= new AudioContext();
  void context.resume();
  return context;
}

function tones(frequencies: number[], seconds: number, volume: number): void {
  const out = audio();
  if (!out) return;
  const gain = out.createGain();
  const end = out.currentTime + seconds;
  gain.gain.setValueAtTime(0, out.currentTime);
  gain.gain.linearRampToValueAtTime(volume, out.currentTime + 0.01);
  gain.gain.setValueAtTime(volume, end - 0.03);
  gain.gain.linearRampToValueAtTime(0, end);
  gain.connect(out.destination);
  for (const frequency of frequencies) {
    const tone = out.createOscillator();
    tone.frequency.value = frequency;
    tone.connect(gain);
    tone.start();
    tone.stop(end);
  }
}

/** 350 and 440 Hz: what a phone line in North America sounds like when it is ready. */
export const dialTone = () => tones([350, 440], 1.1, 0.05);

const ROWS = [697, 770, 852, 941];
const COLUMNS = [1209, 1336, 1477];
export const KEYS = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "*", "0", "#"];

/** The two tones a real keypad sends for this key. */
export function keyTone(key: string): void {
  const at = KEYS.indexOf(key);
  if (at >= 0) tones([ROWS[Math.floor(at / 3)]!, COLUMNS[at % 3]!], 0.12, 0.05);
}

/** Two brass bells and a clapper, for two seconds: an incoming call. */
export function ring(): void {
  const out = audio();
  if (!out) return;
  for (let strike = 0; strike < 36; strike++) {
    const at = out.currentTime + strike * 0.055;
    const gain = out.createGain();
    gain.gain.setValueAtTime(0.0001, at);
    gain.gain.exponentialRampToValueAtTime(0.16, at + 0.004);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.22);
    gain.connect(out.destination);
    for (const overtone of [1, 2.76]) {
      const bell = out.createOscillator();
      bell.frequency.value = (strike % 2 ? 1_480 : 1_180) * overtone;
      bell.connect(gain);
      bell.start(at);
      bell.stop(at + 0.23);
    }
  }
}

/** A rubber stamp on a pad of paper. */
export function thump(): void {
  const out = audio();
  if (!out) return;
  const now = out.currentTime;
  const gain = out.createGain();
  gain.gain.setValueAtTime(0.5, now);
  gain.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
  gain.connect(out.destination);
  const body = out.createOscillator();
  body.frequency.setValueAtTime(150, now);
  body.frequency.exponentialRampToValueAtTime(48, now + 0.12);
  body.connect(gain);
  body.start();
  body.stop(now + 0.17);
}

/** Reads a line out with the browser's own voice. */
export function speak(line: string): void {
  if (muted || !("speechSynthesis" in window)) return;
  speechSynthesis.cancel();
  const words = new SpeechSynthesisUtterance(line);
  words.lang = "en-US";
  words.rate = 0.95;
  speechSynthesis.speak(words);
}
export const hush = () => "speechSynthesis" in window && speechSynthesis.cancel();
