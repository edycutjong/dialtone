import { setState, useStore } from "../session/store.ts";

/** What went wrong, where the page also says what it waits for: always in view. */
export function Problem() {
  const { problem } = useStore();
  if (!problem) return null;
  return (
    <div className="problem problem--toast" role="alert">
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
