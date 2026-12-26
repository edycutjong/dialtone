import { useEffect, useState } from "react";
import { Link } from "../router.tsx";
import { Pad, spellSeconds, useSecondsUntil, useStampLanding } from "../parts/Slip.tsx";
import { Opening } from "../parts/OpenAccount.tsx";
import { Phone } from "../parts/Phone.tsx";
import { Problem } from "../parts/Problem.tsx";
import { act, useStore } from "../session/store.ts";

export function Call() {
  const { record, opening, call } = useStore();
  const [codes, setCodes] = useState<{ name: string; code: string }[]>([]);
  useEffect(() => {
    if (!record) return setCodes([]);
    void act(async (one) => {
      await one.resume();
      setCodes((["Kevin", "Eve"] as const).map((name) => ({ name, code: one.codeFor(name) })));
    });
  }, [record?.account]);

  useStampLanding(record?.slips.find(({ by }) => by !== "thief")?.id);

  return (
    <main className={`page page--call ${call ? "page--talking" : ""}`}>
      <header className="page__head">
        <h1>Pay by talking.</h1>
        <p>
          You are the parent. Pay Mama. Then add Kevin, someone new, and try to pay him straight away.
        </p>
      </header>
      <div className="call">
        <Phone codes={codes} />
        <section aria-label="The message pad">
          <Problem />
          {opening ? <Opening /> : (
            <>
              <Buzz />
              <h2 className="pad__title">The message pad</h2>
              <Pad
                slips={record?.slips.filter(({ by }) => by !== "thief") ?? []}
                empty={
                  <>
                    <p>Every request becomes a slip here, and the account stamps it.</p>
                    {!record && !call && <p className="small">Picking up the phone opens an account with test money. Your browser makes the keys.</p>}
                  </>
                }
              />
            </>
          )}
        </section>
      </div>
      <p className="small honest">
        There is no real phone line yet: this page is the phone. The PIN is checked by this page, so it stops mistakes, not thieves.
        The account’s contract is what stops thieves. If you use the microphone, your browser may send the sound to its maker to be written down.
      </p>
    </main>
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
