/** Opening an account, shown as a form that the ledger fills in. */
import { type ReactNode, useEffect, useState } from "react";
import { explorer } from "../facts.ts";
import { act, getState, useStore } from "../session/store.ts";

/** What each step is for. The words on the left are the ones the core reports. */
export const STEPS: [string, string][] = [
  ["fund a fee payer", "Get test money"],
  ["open the account", "Open an account that is a contract"],
  ["create the people to pay", "Create the people to pay"],
  ["put 100 test XLM in", "Put 100 test lumens in"],
  ["create the payee book", "Start its list of payees, and the hold"],
  ["let the phone key pay", "The phone may pay, 20 lumens a day"],
  ["add a known payee", "The guardian adds Mama"],
  ["let the phone key propose", "The phone may ask for new payees"],
];

/** How long the opening has taken, in seconds. */
function useSeconds(on: boolean): number {
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    if (!on) return setSeconds(0);
    const timer = setInterval(() => setSeconds((n) => n + 1), 1_000);
    return () => clearInterval(timer);
  }, [on]);
  return seconds;
}

/** Opens an account as soon as the page is there: by the time the visitor needs it, it is nearly ready. */
export function useEarlyAccount(): void {
  const { ready, record } = useStore();
  useEffect(() => {
    if (ready && !getState().record && !document.hidden) void act((one) => one.open());
  }, [ready, record?.account]);
}

export function OpenAccount({ label, children }: { label: string; children?: ReactNode }) {
  const { opening, record, problem, ready } = useStore();
  if (opening) return <Opening />;
  if (record) return null;
  return (
    <div className="opener">
      <button type="button" className="button button--main" disabled={!ready} onClick={() => void act((one) => one.open())}>
        {label}
      </button>
      {children}
      {problem && <p className="problem" role="alert">{problem}</p>}
    </div>
  );
}

export function Opening({ children }: { children?: ReactNode }) {
  const { opening = [] } = useStore();
  const seconds = useSeconds(true);
  const done = new Map(opening.map((step) => [step.what, step]));
  const next = STEPS.findIndex(([what]) => !done.has(what));
  return (
    <section className="form" aria-label="Opening your account">
      <header className="form__head">
        <h2>Opening an account</h2>
        <span className="typed">{seconds} s</span>
      </header>
      <p>For you alone, on Stellar testnet. It takes about twenty seconds. {children}</p>
      <p className="form__then"><b>What to look for:</b> Mama is paid at once. Someone new is not, even with the right key and the right PIN.</p>
      <ol>
        {STEPS.map(([what, why], i) => {
          const step = done.get(what);
          return (
            <li key={what} className={step ? "is-done" : i === next ? "is-next" : ""}>
              <span className="tick" aria-hidden="true">{step ? "X" : ""}</span>
              <span>{why}</span>
              {step?.hash ? (
                <a className="hash" href={explorer.tx(step.hash)} target="_blank" rel="noreferrer" aria-label={`Transaction for: ${why}`}>
                  <span className="typed">…{step.hash.slice(-4)}</span>
                </a>
              ) : (
                <span className="typed">{step ? "done" : ""}</span>
              )}
            </li>
          );
        })}
      </ol>
    </section>
  );
}
