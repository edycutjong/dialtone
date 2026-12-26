import { useEffect, useState } from "react";
import { deployment, explorer, HORIZON, provedAt, provedOn, recorded, RPC_KEEPS_MS, sweep } from "../facts.ts";
import { Cord } from "../parts/Cord.tsx";
import { HandsetIcon, KeyIcon, ShieldIcon } from "../parts/icons.tsx";
import { Slip, Stamp } from "../parts/Slip.tsx";
import { Link } from "../router.tsx";

export function Home() {
  return (
    <main className="home">
      <section className="hero">
        <div>
          <h1>Mama gets paid. <em>A stranger has to wait.</em></h1>
          <p className="hero__text">
            Dialtone lets an elderly parent pay by talking, on Stellar. The account holds every new name the phone asks for, so there is time
            to say no. Even if someone has the phone’s key.
          </p>
          <div className="hero__do">
            <Link to="/call" className="button button--main"><HandsetIcon /> Pick up the phone</Link>
            <Link to="/attack" className="button"><KeyIcon /> Steal its key</Link>
          </div>
          <p className="small">Nothing to install and no wallet. It runs on Stellar testnet, with test money.</p>
        </div>
        <Refusal />
      </section>

      <section className="story">
        <h2>Four requests, and what the account said</h2>
        <ol className="story__calls">
          <Call said="Send five to Mama." slip={recorded.mama} tilt={-1.2}>Her family added Mama to the account. She is paid at once.</Call>
          <Call said="Add Kevin." slip={recorded.asked} tilt={0.8}>Nobody knows Kevin yet. The account takes his address, and starts the hold.</Call>
          <Call said="Pay Kevin one." slip={recorded.held} tilt={-0.6}>The right key, and the right signature. It is still too soon.</Call>
          <Call said="Pay Eve one." slip={recorded.never} tilt={1.4}>The family cancelled Eve during her hold. It ended, and she still cannot be paid.</Call>
        </ol>
        <p className="small">Four testnet transactions, sent by our test script on {provedOn}. Open any of them. The words are what a caller would say, and the people are made up.</p>
      </section>

      <Cord />

      <section className="roles">
        <h2>The parent talks. The family decides. The account enforces.</h2>
        <div className="roles__three">
          <Link to="/call" className="role">
            <HandsetIcon />
            <h3>The parent</h3>
            <p>Says “send five to Mama”, hears it read back, and presses a PIN. There is no address to copy.</p>
            <u>Pick up the phone</u>
          </Link>
          <Link to="/guardian" className="role">
            <ShieldIcon />
            <h3>The guardian</h3>
            <p>A son or daughter. Sees every new name the phone asks for, and can cancel it or let it in. Can lock those decisions to a passkey, and let their own phone ring.</p>
            <u>Be the guardian</u>
          </Link>
          <Link to="/attack" className="role">
            <KeyIcon />
            <h3>The thief</h3>
            <p>Has the phone’s key and signs whatever they like. Of {sweep.tried} contract calls we simulated with it, {sweep.refused} were refused. The other {sweep.allowed} are what a phone is for: asking for a new name, and paying Mama within the limit.</p>
            <u>Steal the key</u>
          </Link>
        </div>
      </section>

      <section className="why">
        <h2>Scams work because the money is gone before anyone asks.</h2>
        <div className="why__two">
          <p>
            <b>$3 billion</b>
            is what Americans aged 60 and over reported losing to fraud in 2025, about five times as much as in 2020.{" "}
            <a href="https://www.ftc.gov/news-events/news/press-releases/2026/10/ftc-issues-annual-report-congress-agencys-actions-protect-older-adults" target="_blank" rel="noreferrer">US Federal Trade Commission, October 2026</a>
          </p>
          <p>
            <b>72 hours</b>
            is how much longer British banks may hold a payment that they have good reason to suspect.{" "}
            <a href="https://www.gov.uk/government/news/new-powers-for-banks-to-combat-fraudsters" target="_blank" rel="noreferrer">UK government, October 2024</a>
          </p>
        </div>
        <p className="why__so">
          Banks buy time. Dialtone puts that time into a contract on Stellar. Only the guardian’s signature can cut it short. The phone’s key cannot, and we have no key at all.
        </p>
      </section>

      <section className="limits">
        <h2>What it does not do</h2>
        <ul>
          <li><b>It cannot save someone nobody looks after.</b> If no one cancels during the hold, the new payee can be paid, up to the daily limit. In approval mode they wait for a yes instead.</li>
          <li><b>There is no phone number to call yet.</b> This website is the phone. It understands simple English sentences.</li>
          <li><b>The PIN is checked by the page.</b> It stops slips of the tongue. The contracts are what limit a thief.</li>
          <li><b>It is a hackathon build.</b> Testnet only, with no audit and no real users yet. The guardian’s own phone rings only while the page is open on it.</li>
        </ul>
      </section>

      <section className="last">
        <h2>Someone is about to call.</h2>
        <Link to="/call" className="button button--main"><HandsetIcon /> Pick up the phone</Link>
      </section>

      <footer className="foot">
        <p>
          On Stellar testnet: the{" "}
          <a href={explorer.contract(deployment.contracts.payeeRegistry.id)} target="_blank" rel="noreferrer">payee registry</a> and the{" "}
          <a href={explorer.contract(deployment.contracts.payeeCooloff.id)} target="_blank" rel="noreferrer">cooling-off policy</a> are ours. The smart account and the{" "}
          <a href={explorer.contract(deployment.openzeppelin.spendingLimit)} target="_blank" rel="noreferrer">spending limit</a> are OpenZeppelin’s.
        </p>
      </footer>
    </main>
  );
}

function Call({ said, slip, tilt, children }: { said: string; slip: (typeof recorded)[keyof typeof recorded]; tilt: number; children: React.ReactNode }) {
  return (
    <li>
      <blockquote>“{said}”</blockquote>
      <p>{children}</p>
      <Slip as="div" slip={slip} tilt={tilt} why={false} />
    </li>
  );
}

/** A recorded refusal. The stamp lands when the ledger, asked by this browser, says it failed. */
function Refusal() {
  const { held } = recorded;
  const [answer, setAnswer] = useState<"asking" | "refused" | "silent">("asking");
  // Decided in the browser: the page is written out ahead of time, and this changes with the date.
  const [readable, setReadable] = useState(false);
  useEffect(() => setReadable(Date.now() - provedAt < RPC_KEEPS_MS), []);
  useEffect(() => {
    const asked = new AbortController();
    const typed = new Promise((resolve) => setTimeout(resolve, 1_100));
    fetch(`${HORIZON}/transactions/${held.hash}`, { signal: asked.signal })
      .then((reply) => reply.json())
      .then(async (tx: { successful?: boolean; ledger?: number }) => {
        await typed;
        setAnswer(tx.successful === false && tx.ledger === held.ledger ? "refused" : "silent");
      })
      .catch(() => !asked.signal.aborted && setAnswer("silent"));
    const patience = setTimeout(() => setAnswer((now) => (now === "asking" ? "silent" : now)), 6_000);
    return () => {
      clearTimeout(patience);
      asked.abort();
    };
  }, [held.hash, held.ledger]);
  return (
    <figure className="refusal">
      <div className="refusal__back slip-wrap" aria-hidden="true">
        <div className="slip slip--carbon">
          <div className="slip__head"><span>New payee</span></div>
          <p className="slip__message typed">Kevin</p>
          <Stamp name="HOLDING" />
        </div>
      </div>
      <div className="refusal__front slip-wrap">
        <article className="slip">
          <header className="slip__head"><span>Phone message</span><HandsetIcon /></header>
          <p className="refusal__message typed"><span>Pay Kevin 1</span></p>
          <p className="slip__row"><span className="box typed" aria-hidden="true">X</span> <span className="label">Right key, right signature</span></p>
          <div className="refusal__stamp">
            {answer === "asking" ? <span className="label refusal__asking">Asking the ledger…</span> : <Stamp name="REFUSED" land />}
          </div>
          <p className="typed slip__error">{held.error} <span>{held.code}</span></p>
        </article>
      </div>
      <figcaption>
        {answer === "refused" ? "Your browser has just asked Stellar about this payment: it failed" : `A payment on testnet, refused on ${provedOn}`}, in{" "}
        <a href={explorer.tx(held.hash)} target="_blank" rel="noreferrer">ledger {held.ledger.toLocaleString("en-US")}</a>.
        {readable && <> <a href={explorer.why(held.hash)} target="_blank" rel="noreferrer">See why, in Stellar Lab</a>.</>}
      </figcaption>
    </figure>
  );
}
