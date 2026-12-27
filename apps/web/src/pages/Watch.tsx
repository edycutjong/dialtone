import { useCallback, useEffect, useRef, useState } from "react";
import { type Bell, hangBell, notify, startRinging } from "../bell.ts";
import { explorer, SECONDS_PER_LEDGER } from "../facts.ts";
import { Feed } from "../parts/Feed.tsx";
import { BellIcon } from "../parts/icons.tsx";
import { Handset } from "../parts/Phone.tsx";
import { spellSeconds, Stamp, useCountdown } from "../parts/Slip.tsx";
import { Link } from "../router.tsx";
import { readLink, type Watched } from "../session/link.ts";
import type { Seen, Waiting, Watch as Watching } from "../session/watch.ts";
import { explain } from "../session/store.ts";

const EVERY_MS = 4_000;
/** After this long without an answer, the page has to say that it is blind. */
const BLIND_MS = 20_000;

/** The guardian's other device. It knows one address, and follows it on the ledger. */
export function Watch() {
  // Only the browser knows what comes after the #.
  const [link, setLink] = useState<Watched | "none">();
  useEffect(() => {
    const read = () => setLink(readLink(location.hash) ?? "none");
    read();
    addEventListener("hashchange", read);
    return () => removeEventListener("hashchange", read);
  }, []);

  if (link === "none") {
    return (
      <main className="page page--guardian">
        <header className="page__head">
          <h1>Nothing to watch yet.</h1>
          <p>This page follows one account. Open the guardian’s page, and scan the code there with this device.</p>
        </header>
        <Link to="/guardian" className="button button--main">Go to the guardian’s page</Link>
      </main>
    );
  }
  return <Follow key={link?.account} link={link} />;
}

function Follow({ link }: { link: Watched | undefined }) {
  const [watching, setWatching] = useState<Watching>();
  const [seen, setSeen] = useState<Seen>();
  const [bell, setBell] = useState<Bell>("off");
  const [ringing, setRinging] = useState(false);
  const [busy, setBusy] = useState("");
  const [problem, setProblem] = useState("");
  const [stopped, setStopped] = useState<{ hash: string; ledger: number; all: boolean }>();
  const now = useNow();
  const [opened] = useState(() => Date.now());
  /** The code that reads the ledger never arrived. Only a reload asks for it again. */
  const [unloaded, setUnloaded] = useState(false);

  useEffect(() => (ringing ? startRinging() : undefined), [ringing]);
  const look = useCallback(async (one: Watching) => {
    const next = await one.look();
    setSeen(next);
    if (!next.waiting.length) setRinging(false);
  }, []);

  useEffect(() => {
    if (!link) return;
    let over = false;
    void (async () => {
      let one: Watching | undefined;
      // Also while the page is hidden: that is when it is needed.
      while (!over) {
        if (!one) {
          try {
            await import("../session/buffer.ts");
            const { Watch } = await import("../session/watch.ts");
            setWatching((one = new Watch(link)));
          } catch (error) {
            console.warn(error);
            return setUnloaded(true);
          }
        }
        try {
          await look(one);
        } catch (error) {
          console.warn("Could not read the ledger", error);
        }
        await new Promise((resolve) => setTimeout(resolve, EVERY_MS));
      }
    })();
    return () => void (over = true);
  }, [link, look]);

  // Somebody who was not there at the last look: that is what the bell is for.
  const known = useRef<string[]>([]);
  useEffect(() => {
    if (!seen) return;
    const addresses = seen.waiting.map(({ address }) => address);
    const fresh = addresses.some((address) => !known.current.includes(address));
    known.current = addresses;
    if (!fresh) return;
    setStopped(undefined);
    if (bell === "off") return;
    setRinging(true);
    void notify("Someone new is asking to be paid", "The phone asked for a new payee. Is it someone you know?").catch(console.warn);
  }, [seen, bell]);

  const waiting = seen?.waiting ?? [];
  useEffect(() => {
    document.title = waiting.length ? "Someone is waiting, Dialtone" : "Watching an account, Dialtone";
  }, [waiting.length]);

  const cancel = async (address?: string) => {
    if (!watching) return;
    setRinging(false);
    setProblem("");
    setBusy("Waiting for your passkey, then for the ledger.");
    try {
      const receipt = await watching.cancel(address, waiting.map((one) => one.address));
      await look(watching).catch(() => {});
      setStopped({ ...receipt, all: !address });
    } catch (error) {
      console.warn(error);
      setProblem((error as Error).name === "NotAllowedError" ? "This device did not use the passkey. Nothing was changed. The passkey has to be on this device too." : explain(error));
    } finally {
      setBusy("");
    }
  };

  // Also when it never got a first answer.
  const age = Math.max(0, Math.round((now - (seen?.at ?? opened)) / 1_000));
  const blind = unloaded || age * 1_000 > BLIND_MS;

  return (
    <main className={`page page--guardian page--watch ${ringing && !blind ? "is-ringing" : ""}`}>
      <header className="page__head">
        <div className="watch__phone">{ringing && !blind && <Waves />}<Handset up={ringing && !blind} /></div>
        <h1>{blind ? "The line is dead." : !seen ? "Asking the ledger…" : waiting.length > 1 ? `${waiting.length} new people are asking to be paid.` : waiting.length ? "Someone new is asking to be paid." : "All quiet."}</h1>
        {seen && !blind && waiting.length > 0 && <Soonest seen={seen} />}
        {blind ? (
          <p className="problem" role="alert">{unloaded
            ? "Part of this page did not load. Reload the page. Until then, it cannot warn you."
            : `Stellar testnet has not answered for ${age} seconds. Until it does, this page cannot warn you.`}</p>
        ) : (
          <p role="status">
            {seen
              ? <>{waiting.length ? "" : "Everyone the phone asks for has to wait, and shows up here. "}<span className="typed pulse" key={seen.at}>Ledger {seen.ledger.toLocaleString("en-US")}, {age ? `${age} s ago` : "just now"}</span></>
              : "This page follows one account on Stellar testnet."}
          </p>
        )}
        {ringing && (
          <div className="watch__hush">
            <button type="button" className="button" onClick={() => setRinging(false)}>Silence the bell</button>
            <p>This stops the sound, not the payment. {seen?.passkey ? "To stop the payment, cancel it below." : "To stop the payment, cancel it on the guardian’s page."}</p>
          </div>
        )}
      </header>

      {problem && <p className="problem" role="alert">{problem}</p>}
      <p className="busy" role="status">{busy && <span>{busy}</span>}</p>

      {waiting.length > 1 && seen?.passkey && !blind && (
        <div className="all">
          <p><b>None of them can be paid yet.</b> One signature stops them all.</p>
          <button type="button" className="button button--stop" disabled={Boolean(busy)} onClick={() => void cancel()}>Cancel all {waiting.length}</button>
        </div>
      )}
      {seen && waiting.map((one) => <Asked key={one.address} one={one} seen={seen} busy={Boolean(busy)} blind={blind} cancel={cancel} />)}
      {stopped && (
        <div className="slip-wrap waiting">
          <article className="slip">
            <header className="slip__head"><span>You said no, from this device</span></header>
            <div className="waiting__top"><p>{stopped.all ? "Everyone who was still on hold is cancelled." : "They cannot be paid now."}</p><Stamp name="CANCELLED" land /></div>
            <footer className="slip__foot"><a className="hash" href={explorer.tx(stopped.hash)} target="_blank" rel="noreferrer"><span className="typed">…{stopped.hash.slice(-4)}</span> See it on the ledger, {stopped.ledger.toLocaleString("en-US")}</a></footer>
          </article>
        </div>
      )}

      <section className={`bell ${bell === "off" || blind ? "" : "bell--on"}`}>
        <BellIcon />
        <div>
          <h2>{blind ? "It cannot warn you right now" : bell === "off" ? "Let this device ring" : "It will ring"}</h2>
          {blind ? <p>{unloaded ? "Nothing reaches this page until you reload it." : "Nothing reaches this page until Stellar testnet answers. It keeps trying."}</p> : <p>
            {bell === "off" && "Press once, and it rings when the phone asks for someone new. Your browser may ask whether it can show notifications."}
            {bell === "rings" && "When the phone asks for someone new, you hear it here. This browser shows no notifications."}
            {bell === "rings and notifies" && "When the phone asks for someone new, you hear it, and a notification shows up."}
          </p>}
          <p className="small">Keep this page open. If you close it, or the device goes to sleep, nothing warns you.</p>
          {bell === "off" && !blind && (
            <button type="button" className="button button--main" onClick={() => void hangBell().then(setBell, () => setBell("rings"))}>Let it ring</button>
          )}
        </div>
      </section>

      {seen && (
        <section>
          <h2>What the account did</h2>
          <p className="small">
            {(Number(seen.balance) / 1e7).toLocaleString("en-US")} XLM in it.{" "}
            {seen.rules.approvalMode ? "New payees wait for the guardian’s yes." : `New payees wait ${spellHold(seen.rules.holdLedgers)}.`}
          </p>
          <Feed feed={seen.feed} nameOf={short} empty={seen.complete ? "Nothing in the last week." : "Reading the last week…"} />
        </section>
      )}
      {link && (
        <p className="small">
          The link to this page can only look. It holds the address of{" "}
          <a href={explorer.contract(link.account)} target="_blank" rel="noreferrer" className="typed">{short(link.account)}</a>, and no key.{seen?.passkey && " What cancels is your passkey, if this device has it."}
        </p>
      )}
    </main>
  );
}

/** Kept on one line, with word joiners. */
const short = (address: string) => `${address.slice(0, 4)}\u2060…\u2060${address.slice(-4)}`;
const spellHold = (ledgers: number) => {
  const seconds = ledgers * SECONDS_PER_LEDGER;
  return seconds >= 7_200 ? `about ${Math.round(seconds / 3_600)} hours` : `about ${Math.round(seconds / 60)} ${seconds < 90 ? "minute" : "minutes"}`;
};

const Waves = () => (
  <svg className="watch__waves" viewBox="0 0 924 200" aria-hidden="true">
    {[90, 130, 170].map((r) => {
      const [x, y] = [r * 0.848, r * 0.53];
      return <path key={r} d={`M${200 - x} ${100 - y}A${r} ${r} 0 0 0 ${200 - x} ${100 + y}M${724 + x} ${100 - y}A${r} ${r} 0 0 1 ${724 + x} ${100 + y}`} />;
    })}
  </svg>
);

/** How long is left to say no, for whoever is first. */
function Soonest({ seen }: { seen: Seen }) {
  const until = seen.waiting.reduce<number | undefined>((first, one) => (one.until && (!first || one.until < first) ? one.until : first), undefined);
  const seconds = useCountdown(until, seen.ledger, seen.at);
  if (!until) return <p className="watch__left">They wait for the guardian’s yes.</p>;
  return <p className="watch__left"><b className="typed">{spellSeconds(seconds)}</b> left to say no</p>;
}

function Asked({ one: { address, until }, seen, busy, blind, cancel }: { one: Waiting; seen: Seen; busy: boolean; blind: boolean; cancel: (address: string) => Promise<void> }) {
  const seconds = useCountdown(until, seen.ledger, seen.at);
  const part = Math.min(1, seconds / (seen.rules.holdLedgers * SECONDS_PER_LEDGER));
  return (
    <div className="slip-wrap waiting">
      <article className="slip slip--carbon">
        <header className="slip__head"><span>The phone asked for a new payee</span></header>
        <div className="waiting__top">
          <p className="waiting__name typed">{short(address)}</p>
          <Stamp name="HOLDING" />
        </div>
        <p>The ledger keeps addresses, not names. Ring home, and ask who this is.</p>
        <p className="address typed">{address}</p>
        {until && blind ? (
          <p className="clock">When the line went dead, they had to wait until ledger {until.toLocaleString("en-US")}. This page cannot tell what happened since.</p>
        ) : until ? (
          <div className="clock">
            <p><b className="typed">{spellSeconds(seconds)}</b> until they can be paid, at ledger {until.toLocaleString("en-US")}</p>
            <div className="clock__line"><i style={{ transform: `scaleX(${part})` }} /></div>
          </div>
        ) : (
          <p className="clock">They wait until the guardian says yes. Time does not let them in.</p>
        )}
        {seen.passkey ? (
          <>
            <div className="waiting__do">
              <button type="button" className="button button--stop" disabled={busy} onClick={() => void cancel(address)}>Cancel, with your passkey</button>
            </div>
            <p className="small">A passkey guards this account. If it is on this device too, you can cancel right here.</p>
          </>
        ) : (
          <p><b>To cancel, go to the guardian’s page in the browser that opened the account.</b> No passkey guards it yet, so this device can only look.</p>
        )}
      </article>
    </div>
  );
}

/** The time, once a second. */
function useNow(): number {
  const [now, setNow] = useState(0);
  useEffect(() => {
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 1_000);
    return () => clearInterval(timer);
  }, []);
  return now;
}
