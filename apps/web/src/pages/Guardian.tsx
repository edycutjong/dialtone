import type { Announced } from "@dialtone/core/chain";
import { explorer, SECONDS_PER_LEDGER } from "../facts.ts";
import { OpenAccount } from "../parts/OpenAccount.tsx";
import { Busy, Problem } from "../parts/Problem.tsx";
import { spellSeconds, Stamp, useSecondsUntil } from "../parts/Slip.tsx";
import { Link } from "../router.tsx";
import { type AccountRecord, UNNAMED } from "../session/record.ts";
import { act, useStore } from "../session/store.ts";

export function Guardian() {
  const { record, payees, rules, busy } = useStore();
  const who = Object.entries(payees);
  const waiting = who.filter(([, { state }]) => state === "Holding" || state === "AwaitingApproval");
  const allowed = who.filter(([, { state }]) => state === "Active");
  const stopped = who.flatMap(([address, status]) => (status.state === "Cancelled" ? [{ address, until: status.until }] : []));
  const newcomer = record && (["Kevin", "Eve"] as const).find((name) => payees[record.people[name]]?.state === "Absent");

  return (
    <main className="page page--guardian">
      <header className="page__head">
        <h1>{waiting.length ? "Someone is waiting." : "You decide who gets paid."}</h1>
        <p>You are the guardian. When the phone asks for a new name, it shows up here, and it cannot be paid yet.</p>
      </header>
      {!record && (
        <OpenAccount label="Open a test account">
          <p className="small">The phone and the guardian share one account. Open it here or on the call page.</p>
        </OpenAccount>
      )}
      {record && (
        <>
          <Problem />
          <Busy />

          <section aria-label="Waiting for you">
            {waiting.map(([address, status]) => (
              <Waiting key={address} record={record} address={address} until={status.state === "Holding" ? status.until : undefined} hold={rules?.holdLedgers ?? 24} />
            ))}
            {stopped.map((one) => <Stopped key={one.address} record={record} {...one} />)}
            {!rules && <p className="calm">Reading the ledger…</p>}
            {rules && !busy && waiting.length === 0 && (
              <p className="calm">
                Nobody is waiting.{" "}
                {newcomer && <><Link to="/call">Pick up the phone</Link> and say “Add {newcomer}”, then come back. You can keep both pages open, side by side.</>}
              </p>
            )}
          </section>

          <section>
            <h2>They can be paid</h2>
            <ul className="rows">
              {allowed.map(([address]) => (
                <Row key={address} record={record} address={address}>
                  <button type="button" className="button button--quiet" disabled={Boolean(busy)} onClick={() => void act((one) => one.cancel(address))}>
                    Remove
                  </button>
                </Row>
              ))}
              {rules && !allowed.length && <li>Nobody.</li>}
            </ul>
          </section>

          <Settings />
          <Passkey record={record} />

          <section>
            <h2>What the account did</h2>
            <p>Read from the ledger, not from this browser. A refused request leaves no trace here. Those are on the message pad.</p>
            <Feed record={record} />
          </section>
          <p className="small">
            The account: <a href={explorer.contract(record.account)} target="_blank" rel="noreferrer" className="typed">{short(record.account)}</a>.{" "}
            <button type="button" className="link" disabled={Boolean(busy)} onClick={() => void act(async (one) => one.forget())}>Throw this account away</button>
          </p>
        </>
      )}
    </main>
  );
}

const short = (address: string) => `${address.slice(0, 4)}…${address.slice(-4)}`;
const nameIn = (record: AccountRecord, address: string) => record.names[address] ?? "No name given";
const capital = (text: string) => text[0]!.toUpperCase() + text.slice(1);

function Waiting({ record, address, until, hold }: { record: AccountRecord; address: string; until: number | undefined; hold: number }) {
  const { busy } = useStore();
  const seconds = useSecondsUntil(until);
  const name = capital(nameIn(record, address));
  const part = Math.min(1, seconds / (hold * SECONDS_PER_LEDGER));
  return (
    <div className="slip-wrap waiting">
      <article className="slip slip--carbon">
        <header className="slip__head"><span>The phone asked for a new payee</span></header>
        <div className="waiting__top">
          <div>
            <p className="waiting__name typed">{name}</p>
            <p className="small">
              {address === record.people.Thief
                ? "Nobody phoned about this one. It was signed with a stolen copy of the phone’s key."
                : nameIn(record, address) === UNNAMED
                  ? "This browser has no name for them. The request was signed with the phone’s key."
                  : "That is what the caller called them. Do you know who it is?"}
            </p>
          </div>
          <Stamp name="HOLDING" />
        </div>
        <p className="address typed">{address}</p>
        {until ? (
          <div className="clock">
            <p><b className="typed">{spellSeconds(seconds)}</b> until they can be paid, at ledger {until.toLocaleString("en-US")}</p>
            <div className="clock__line"><i style={{ transform: `scaleX(${part})` }} /></div>
          </div>
        ) : (
          <p className="clock">They wait until you say yes. Time does not let them in.</p>
        )}
        <div className="waiting__do">
          <button type="button" className="button button--stop" disabled={Boolean(busy)} onClick={() => void act((one) => one.cancel(address))}>Cancel {nameIn(record, address)}</button>
          <button type="button" className="button" disabled={Boolean(busy)} onClick={() => void act((one) => one.approve(address))}>I know them, let them in</button>
        </div>
      </article>
    </div>
  );
}

/** What a no is worth: the same phone, the same key, and still no payment. */
function Stopped({ record, address, until }: { record: AccountRecord; address: string; until: number }) {
  const seconds = useSecondsUntil(until);
  const name = capital(nameIn(record, address));
  const thief = address === record.people.Thief;
  const known = record.labels.some((label) => label.address === address);
  return (
    <div className="slip-wrap waiting">
      <article className="slip">
        <header className="slip__head"><span>You said no</span></header>
        <div className="waiting__top">
          <p className="waiting__name typed">{name}</p>
          <Stamp name="CANCELLED" land />
        </div>
        <p>
          They cannot be paid now: not with the PIN, and not with the phone’s key.{" "}
          {seconds > 0
            ? `The phone cannot ask for them again for about ${Math.ceil(seconds / 60)} ${seconds > 60 ? "minutes" : "minute"}. If it asks after that, the wait starts all over.`
            : "If the phone asks for them again, the wait starts all over."}
        </p>
        {(known || thief) && (
          <p className="waiting__proof">
            {thief ? <Link to="/attack">Be the thief again, and see</Link> : <Link to="/call">{`Try to pay ${name} from the phone`}</Link>}. The account will refuse.
          </p>
        )}
      </article>
    </div>
  );
}

function Row({ record, address, children }: { record: AccountRecord; address: string; children: React.ReactNode }) {
  return (
    <li>
      <span>
        <b>{capital(nameIn(record, address))}</b>
        <a className="typed hash" href={`https://stellar.expert/explorer/testnet/account/${address}`} target="_blank" rel="noreferrer">{short(address)}</a>
      </span>
      {children}
    </li>
  );
}

const HOLDS = [
  { ledgers: 12, name: "1 minute", why: "to try it out" },
  { ledgers: 24, name: "2 minutes", why: "this demo" },
  { ledgers: 17_280, name: "1 day", why: "for real life" },
];

function Settings() {
  const { rules, busy } = useStore();
  if (!rules) return null;
  const { approvalMode, holdLedgers } = rules;
  const mode = (on: boolean, title: string, text: string) => (
    <label className="choice">
      <input type="radio" name="mode" checked={approvalMode === on} disabled={Boolean(busy)} onChange={() => void act((one) => one.setApprovalMode(on))} />
      <span><b>{title}</b>{text}</span>
    </label>
  );
  return (
    <section>
      <h2>When someone new is asked for</h2>
      <fieldset className="choices">
        <legend className="hidden">When someone new is asked for</legend>
        {mode(false, "Let them in after a wait", "They can be paid once the wait is over, unless you cancel.")}
        {mode(true, "Wait for my OK", "They cannot be paid until you say yes, however long it takes.")}
      </fieldset>
      <fieldset className="holds" disabled={approvalMode || Boolean(busy)}>
        <legend>How long is the wait?</legend>
        {HOLDS.map(({ ledgers, name, why }) => (
          <label key={ledgers} className="choice">
            <input type="radio" name="hold" checked={holdLedgers === ledgers} onChange={() => void act((one) => one.setHold(ledgers))} />
            <span><b>{name}</b>{why}</span>
          </label>
        ))}
      </fieldset>
      <p className="small">Both are written on the ledger. A new wait counts for names asked for from now on.</p>
    </section>
  );
}

function Passkey({ record }: { record: AccountRecord }) {
  const { busy } = useStore();
  const { secret, passkey } = record.guardian;
  const can = typeof window !== "undefined" && "PublicKeyCredential" in window;
  if (passkey && !secret) {
    return (
      <section className="passkey passkey--on">
        <h2>Your passkey guards this account</h2>
        <p>Every decision on this page now needs your fingerprint, face or device PIN. No guardian key is left in this browser. If you lose the passkey, this version has no way back in.</p>
      </section>
    );
  }
  return (
    <section className="passkey">
      <h2>{passkey ? "One step left" : "Make it yours, with a passkey"}</h2>
      {passkey ? (
        <p>The passkey is on the account, next to the key in this browser. Until the old key is signed away, every decision needs both.</p>
      ) : (
        <p>
          Right now the guardian’s key sits in this browser, so that you can look around without signing up. Switch to a passkey, and only that
          passkey can decide. Your device asks twice: once to make it, and once to sign the old key away.
        </p>
      )}
      <button type="button" className="button" disabled={Boolean(busy) || !can} onClick={() => void act((one) => one.takePasskey())}>
        {passkey ? "Finish the switch" : "Use my passkey"}
      </button>
      {!can && <p className="small">This browser has no passkeys. Everything else works with the key it has.</p>}
    </section>
  );
}

/** The contracts' own events, in words. */
function tell(event: Announced, record: AccountRecord): string | undefined {
  const name = nameIn(record, event.topics[1] ?? "");
  const data = event.data as Record<string, unknown> | bigint;
  const field = (key: string) => String((data as Record<string, unknown>)[key]);
  switch (event.name) {
    case "transfer": {
      const amount = typeof data === "bigint" ? data : (data as { amount?: bigint }).amount;
      return `Paid ${name} ${Number(amount) / 1e7} XLM`;
    }
    case "payee_proposed": return `The phone asked for ${name}, on hold until ledger ${Number(field("activates_at")).toLocaleString("en-US")}`;
    case "payee_added": return `The guardian added ${name}`;
    case "payee_approved": return `The guardian let ${name} in`;
    case "payee_cancelled": return `The guardian cancelled ${name}`;
    case "hold_restarted": return `A new hold started for ${name}`;
    case "delay_set": return `The wait is now ${Number(field("delay_ledgers")).toLocaleString("en-US")} ledgers`;
    case "veto_set": return field("on") === "true" ? "New payees now wait for the guardian’s OK" : "New payees now clear after the hold";
    case "book_initialised": return "The list of payees was started";
    default: return undefined;
  }
}

function Feed({ record }: { record: AccountRecord }) {
  const { feed } = useStore();
  const told = feed.map((event) => ({ event, text: tell(event, record) })).filter(({ text }) => text);
  if (!told.length) return <p className="small">Reading the ledger…</p>;
  return (
    <ol className="feed">
      {told.map(({ event, text }) => (
        <li key={event.id}>
          <span className="typed">{event.ledger.toLocaleString("en-US")}</span>
          <span>{text}</span>
          <a className="typed hash" href={explorer.tx(event.hash)} target="_blank" rel="noreferrer" aria-label={`Transaction: ${text}`}>…{event.hash.slice(-4)}</a>
        </li>
      ))}
    </ol>
  );
}
