import { useEffect, useState } from "react";
import { Link } from "../router.tsx";
import { Pad, spellSeconds, useSecondsUntil, useStampLanding } from "../parts/Slip.tsx";
import { Opening, useEarlyAccount } from "../parts/OpenAccount.tsx";
import { Phone } from "../parts/Phone.tsx";
import { Problem } from "../parts/Problem.tsx";
import { act, useStore } from "../session/store.ts";

export function Call() {
  const { record, opening, call } = useStore();
  const [codes, setCodes] = useState<{ name: string; code: string }[]>([]);
  useEarlyAccount();
  const people = record?.account ?? (opening ? "early" : undefined);
  useEffect(() => {
    if (!people) return setCodes([]);
    void act(async (one) => {
      setCodes((["Kevin", "Eve"] as const).map((name) => ({ name, code: one.codeFor(name) })));
      await one.resume();
    });
  }, [people]);

  const steps = useScript();
  const next = steps.find(({ done }) => !done);
  useStampLanding(record?.slips.find(({ by }) => by !== "thief")?.id);

  return (
    <main className={`page page--call ${call ? "page--talking" : ""}`}>
      <header className="page__head">
        <h1>Pay by talking.</h1>
        <p>You are the parent. Do these four things, and watch what the account says.</p>
      </header>
      <Script steps={steps} />
      <div className="call">
        <Phone codes={codes} next={next?.say} />
        <section aria-label="The message pad">
          <Problem />
          {opening ? <Opening>Pick up and talk in the meantime. Only a payment has to wait for this.</Opening> : (
            <>
              <Buzz />
              <h2 className="pad__title">The message pad</h2>
              <Pad
                slips={record?.slips.filter(({ by }) => by !== "thief") ?? []}
                empty={
                  <>
                    <p>Each payment or new name you confirm becomes a slip here, stamped with the answer.</p>
                  </>
                }
              />
            </>
          )}
        </section>
      </div>
      <p className="small honest">
        There is no real phone line yet: this page is the phone. The PIN is checked by this page, so it stops mistakes, not thieves.
        The account’s contract is what limits a thief. If you use the microphone, your browser may send the sound to its maker to be written down.
      </p>
    </main>
  );
}

interface Step {
  text: string;
  say?: string;
  done: boolean;
}

/** The story, and how far this visitor is in it. Read from the slips and the ledger. */
function useScript(): Step[] {
  const { record, payees } = useStore();
  const slips = record?.slips.filter(({ by }) => by === "phone") ?? [];
  const has = (start: string, stamp?: string) => slips.some((slip) => slip.title.startsWith(start) && (!stamp || slip.stamp === stamp));
  const kevin = record && payees[record.people.Kevin]?.state;
  return [
    { text: "Pay Mama", say: "Send five lumens to Mama", done: has("Pay Mama", "CLEARED") },
    { text: "Add Kevin, someone new", say: "Add Kevin", done: has("New payee: Kevin") },
    { text: kevin === "Active" ? "Pay him: his wait is over" : "Try to pay him straight away", say: "Pay Kevin one lumen", done: has("Pay Kevin", "REFUSED") || has("Pay Kevin", "CLEARED") },
    { text: "Be his guardian, and say no", done: kevin === "Cancelled" },
  ];
}

function Script({ steps }: { steps: Step[] }) {
  const { record, busy } = useStore();
  const next = steps.findIndex(({ done }) => !done);
  return (
    <div className="script">
      <ol>
        {steps.map(({ text, done }, i) => (
          <li key={i} className={done ? "is-done" : i === next ? "is-next" : ""} {...(i === next && { "aria-current": "step" as const })}>
            <span className="tick" aria-hidden="true">{done ? "X" : i + 1}</span>
            <span>{i === 3 && !done && record ? <Link to="/guardian">{text}</Link> : text}{done && <span className="hidden">, done</span>}</span>
          </li>
        ))}
      </ol>
      {next < 0 && <p>That is the whole story. <Link to="/attack">Now steal the phone’s key</Link>.</p>}
      {record && steps.some(({ done }) => done) && (
        <button type="button" className="link" disabled={Boolean(busy)} onClick={() => void act(async (one) => one.forget())}>Start over</button>
      )}
    </div>
  );
}

/** What the guardian's own phone would show at this moment. */
function Buzz() {
  const { payees, record, rules } = useStore();
  const [address, status] = Object.entries(payees).find(([, { state }]) => state === "Holding" || state === "AwaitingApproval") ?? [];
  const seconds = useSecondsUntil(status?.state === "Holding" ? status.until : undefined);
  if (!address || !record) return null;
  const name = record.names[address] ?? "someone new";
  return (
    <Link to="/guardian" className="buzz">
      <span className="label">On the guardian’s page, now</span>
      <b>Someone asked to add {name}.</b>
      <span>
        {rules?.approvalMode ? "Nothing happens until you say yes." : seconds ? `You have ${spellSeconds(seconds)} to say no.` : "The hold is ending."} <u>Answer</u>
      </span>
    </Link>
  );
}
