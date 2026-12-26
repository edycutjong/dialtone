import { useEffect, useRef, useState } from "react";
import type { AttackId } from "@dialtone/core/chain";
import { sweep } from "../facts.ts";
import { KeyIcon } from "../parts/icons.tsx";
import { OpenAccount } from "../parts/OpenAccount.tsx";
import { Busy, Problem } from "../parts/Problem.tsx";
import { Pad, spellSeconds, useSecondsUntil, useStampLanding } from "../parts/Slip.tsx";
import { Link } from "../router.tsx";
import { act, useStore } from "../session/store.ts";

const ATTACKS: { id: AttackId; title: string; text: string }[] = [
  { id: "pay held", title: "Add yourself, and take 1 XLM", text: "You are a new payee. The hold has only just begun." },
  { id: "pay stranger", title: "Pay a stranger", text: "Skip the list. Send to an address nobody has heard of." },
  { id: "over limit", title: "Drain it through Mama", text: "She is allowed. Send her more than a day’s limit." },
  { id: "approve", title: "Approve yourself", text: "Say yes in the guardian’s place." },
  { id: "shorten hold", title: "Shorten the hold", text: "Make the wait one ledger, about five seconds." },
  { id: "allowance", title: "Take an allowance", text: "Do not pay. Permit yourself to collect 50 XLM later." },
  { id: "become owner", title: "Become the owner", text: "Add the phone’s key to the guardian’s." },
  { id: "drop check", title: "Remove the check", text: "Take the payee rule off payments altogether." },
];

export function Attack() {
  const { record, busy, stolen, payees } = useStore();
  const slips = record?.slips.filter(({ by }) => by === "thief") ?? [];
  useStampLanding(slips[0]?.id);
  const [all, setAll] = useState(false);
  const going = useRef(false);

  const tryAll = () =>
    act(async (one) => {
      setAll(true);
      going.current = true;
      try {
        for (const { id } of ATTACKS) if (going.current) await one.attack(id);
      } finally {
        setAll(false);
      }
    });
  useEffect(() => () => void (going.current = false), []);

  const refused = slips.filter(({ stamp }) => stamp === "REFUSED").length;
  const took = stolen === undefined ? undefined : Number(stolen) / 1e7;
  const thief = record && payees[record.people.Thief];

  return (
    <main className="page page--attack">
      <header className="page__head">
        <h1>You stole the phone’s key.</h1>
        <p>It signs payments, and it works. Take what you can.</p>
      </header>
      {!record && (
        <OpenAccount label="Open an account to rob">
          <p className="small">Your browser opens a test account with 100 lumens in it, and hands you the key that its phone pays with.</p>
        </OpenAccount>
      )}
      {record && (
        <>
          <KeyTag secret={record.phoneSecret} />
          <Problem />
          <Busy />
          <div className="attack">
            <section aria-label="Attacks">
              <div className="attack__head">
                <h2>Try to steal</h2>
                {all ? (
                  <button type="button" className="button button--quiet" onClick={() => void (going.current = false)}>Stop after this one</button>
                ) : (
                  <button type="button" className="button button--main" disabled={Boolean(busy)} onClick={() => void tryAll()}>Try all eight</button>
                )}
              </div>
              <ul className="attacks">
                {ATTACKS.map(({ id, title, text }) => (
                  <li key={id}>
                    <button type="button" disabled={Boolean(busy) || all} onClick={() => void act((one) => one.attack(id))}>
                      <span><b>{title}</b>{text}</span>
                      <i aria-hidden="true">Try</i>
                    </button>
                  </li>
                ))}
              </ul>
                  <Wait held={thief?.state} until={thief?.state === "Holding" ? thief.until : undefined} />
            </section>
            <section aria-label="What the account said">
              <div className="score">
                <p className="label">In the thief’s pocket, read from the ledger</p>
                <p className="score__sum" key={took}>{took ?? "…"} <small>XLM</small></p>
                <p>{refused ? `${refused} ${refused === 1 ? "try" : "tries"} refused. Each is a failed transaction you can open.` : "You have not tried yet."}</p>
              </div>
              <Pad slips={slips} empty={<p>What the account says to each try lands here.</p>} />
            </section>
          </div>
          <p className="small honest">
            Eight is what fits on a page. <code className="typed">pnpm attack</code> also simulates {sweep.tried} contract calls with the stolen key: {sweep.refused} are refused,
            and {sweep.allowed} are what a phone is for: asking for a new payee, and paying Mama within the limit.
          </p>
        </>
      )}
    </main>
  );
}

function KeyTag({ secret }: { secret: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="tag">
      <span className="tag__hole" aria-hidden="true" />
      <KeyIcon />
      <div>
        <p className="label">The phone’s secret key</p>
        <p className="tag__key typed">{secret}</p>
        <p className="small">Real, and made for you a moment ago. It guards test money only, and nobody else has it.</p>
      </div>
      <button
        type="button"
        className="button button--quiet"
        onClick={() => void navigator.clipboard.writeText(secret).then(() => setCopied(true), () => setCopied(false))}
      >
        {copied ? "Copied" : "Copy it"}
      </button>
    </div>
  );
}

/** What the hold does not stop, on the same page as what it does. */
function Wait({ held, until }: { held: string | undefined; until: number | undefined }) {
  const { busy } = useStore();
  const seconds = useSecondsUntil(until);
  if (held === "Holding" || held === "AwaitingApproval") {
    return (
      <aside className="wait">
        <h3>Or you could just wait.</h3>
        <p>
          {held === "Holding" ? <>In <b className="typed">{spellSeconds(seconds)}</b> your hold ends, and you can be paid like anyone else, up to 20 XLM a day.</> : <>In approval mode, waiting does not help you.</>}{" "}
          Unless the guardian looks first. <Link to="/guardian">Be the guardian, and cancel the thief</Link>.
        </p>
      </aside>
    );
  }
  if (held === "Active") {
    return (
      <aside className="wait wait--over">
        <h3>Nobody stopped you.</h3>
        <p>The hold is over, and the guardian did not look. Now only the daily limit is left. This is what Dialtone does not prevent, and why approval mode exists.</p>
        <button type="button" className="button button--stop" disabled={Boolean(busy)} onClick={() => void act((one) => one.cashOut())}>Take what the limit allows</button>
      </aside>
    );
  }
  if (held === "Cancelled") {
    return (
      <aside className="wait">
        <h3>The guardian cancelled you.</h3>
        <p>You cannot be paid, and you cannot ask again until a cooldown of 500 ledgers has passed, about 40 minutes.</p>
      </aside>
    );
  }
  return null;
}
