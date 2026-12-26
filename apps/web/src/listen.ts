/** The browser's speech recognition, where there is one. */
interface Recognition {
  lang: string;
  interimResults: boolean;
  onresult: (event: { results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void;
  onerror: (event: { error: string }) => void;
  onend: () => void;
  start(): void;
  stop(): void;
}

const engine = () => {
  const { SpeechRecognition, webkitSpeechRecognition } = window as unknown as Record<string, new () => Recognition>;
  return SpeechRecognition ?? webkitSpeechRecognition;
};
export const canListen = () => engine() !== undefined;

/** Listens to one sentence. Returns how to stop. */
export function listen(on: {
  hearing: (words: string) => void;
  heard: (sentence: string) => void;
  failed: (why: string) => void;
  over: () => void;
}): () => void {
  const recognition = new (engine()!)();
  recognition.lang = "en-US";
  recognition.interimResults = true;
  recognition.onresult = ({ results }) => {
    const last = results[results.length - 1]!;
    const words = last[0]!.transcript.trim();
    if (last.isFinal) on.heard(words);
    else on.hearing(words);
  };
  recognition.onerror = ({ error }) =>
    on.failed(error === "not-allowed" ? "The microphone is off for this page. You can type instead." : "I heard nothing. Try again, or type.");
  recognition.onend = on.over;
  recognition.start();
  return () => recognition.stop();
}
