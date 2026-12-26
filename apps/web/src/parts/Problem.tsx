import { setState, useStore } from "../session/store.ts";

export function Problem() {
  const { problem } = useStore();
  if (!problem) return null;
  return (
    <div className="problem" role="alert">
      <p>{problem}</p>
      <button type="button" className="link" onClick={() => setState({ problem: undefined })}>Close</button>
    </div>
  );
}

/** What the page waits for. Always in the same place, since the passkey prompt covers the middle. */
export function Busy() {
  const { busy } = useStore();
  return <p className="busy" role="status">{busy && <span>{busy}</span>}</p>;
}
