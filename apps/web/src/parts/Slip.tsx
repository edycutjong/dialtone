/** The signature of this product: every request is a phone message slip, and the account stamps it. */
import type { CSSProperties, ReactNode } from "react";
import { useEffect, useRef, useState } from "react";
import { explorer, SECONDS_PER_LEDGER } from "../facts.ts";
import type { Slip as SlipData, Stamp as StampName } from "../session/record.ts";
import { useStore } from "../session/store.ts";
import { thump } from "../sound.ts";
import { HandsetIcon, KeyIcon, ShieldIcon } from "./icons.tsx";

const INK: Record<StampName, string> = {
  CLEARED: "after",
  APPROVED: "after",
  HOLDING: "before",
  REFUSED: "refused",
  CANCELLED: "refused",
  "NOT SENT": "muted",
  UNCONFIRMED: "muted",
};

export const Stamp = ({ name, land = false }: { name: StampName; land?: boolean }) => (
  <span key={name} className={`stamp stamp--${INK[name]} ${land ? "stamp--land" : ""}`}>
    {name}
  </span>
);

export const SIGNED_BY = { phone: "the phone's key", guardian: "the guardian", thief: "the thief, with the phone's key" };
const HEAD = { phone: "Phone message", guardian: "From the guardian", thief: "From the thief" };
const ICON = { phone: HandsetIcon, guardian: ShieldIcon, thief: KeyIcon };

export function Slip({
  slip,
  stamp = slip.stamp,
  land,
  tilt = 0,
  children,
  as: Tag = "li",
  why = true,
}: {
  slip: SlipData;
  stamp?: StampName | undefined;
  land?: boolean;
  tilt?: number;
  children?: ReactNode;
  as?: "li" | "div";
  /** Offer the reason for a refusal. Off for old records, which Lab can no longer read. */
  why?: boolean;
}) {
  const Icon = ICON[slip.by];
  return (
    <Tag className={`slip-wrap ${land ? "slip-wrap--land" : ""}`} style={{ "--tilt": `${tilt}deg` } as CSSProperties}>
      <article className={`slip ${slip.did === "add" ? "slip--carbon" : ""}`}>
        <header className="slip__head">
          <span>{slip.did === "add" ? "New payee" : HEAD[slip.by]}</span>
          <Icon />
        </header>
        <p className="slip__message typed">{slip.did === "add" && slip.by === "phone" ? slip.title.replace("New payee: ", "") : slip.title}</p>
        <div className="slip__row">
          <span className="label">Signed</span>
          <span className="typed">{SIGNED_BY[slip.by]}</span>
        </div>
        <div className="slip__verdict">
          <Stamp name={stamp} {...(land !== undefined && { land })} />
          <div className="slip__why">
            {slip.error && (
              <p className="typed slip__error">
                {slip.error} <span>{slip.code}</span>
              </p>
            )}
            {slip.by === "phone" && slip.stamp === "REFUSED" && slip.hash && <p>Signed and sent. {slip.did === "pay" ? "The account’s contract" : "The contract that keeps the list"} said no.</p>}
            {children ?? (slip.note && <p>{slip.note}</p>)}
          </div>
        </div>
        <footer className="slip__foot">
          {slip.hash ? (
            <a href={explorer.tx(slip.hash)} target="_blank" rel="noreferrer" className="hash">
              <span className="typed">…{slip.hash.slice(-4)}</span> See it on the ledger, {slip.ledger?.toLocaleString("en-US")}
            </a>
          ) : (
            <span>{slip.stamp === "REFUSED" ? "Refused when tried out. Nothing was sent." : "Nothing on the ledger."}</span>
          )}
          {why && slip.stamp === "REFUSED" && slip.hash && (
            <a href={explorer.why(slip.hash)} target="_blank" rel="noreferrer" className="hash">Why it failed, in Stellar Lab</a>
          )}
        </footer>
      </article>
    </Tag>
  );
}

/** Seconds until a ledger closes. */
export function useSecondsUntil(ledger: number | undefined): number {
  const { ledger: now, ledgerSeenAt } = useStore();
  return useCountdown(ledger, now, ledgerSeenAt);
}
/** Counts down between two looks at the network. */
export function useCountdown(ledger: number | undefined, now: number, seenAt: number): number {
  const [, refresh] = useState(0);
  useEffect(() => {
    if (!ledger) return;
    const timer = setInterval(() => refresh((n) => n + 1), 500);
    return () => clearInterval(timer);
  }, [ledger]);
  if (!ledger || !now) return 0;
  const since = Math.min((Date.now() - seenAt) / 1_000, SECONDS_PER_LEDGER * 2);
  return Math.max(0, Math.round((ledger - now) * SECONDS_PER_LEDGER - since));
}

export function spellSeconds(seconds: number): string {
  if (seconds >= 7_200) return `${Math.round(seconds / 3_600)} hours`;
  if (seconds >= 600) return `${Math.round(seconds / 60)} minutes`;
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

/** A slip that follows its payee: from HOLDING to CLEARED or CANCELLED. */
export function LiveSlip({ slip, latest, fresh }: { slip: SlipData; latest: boolean; fresh: boolean }) {
  const { payees } = useStore();
  const status = latest && slip.address && slip.stamp === "HOLDING" ? payees[slip.address] : undefined;
  const until = status?.state === "Holding" ? status.until : undefined;
  const seconds = useSecondsUntil(until);
  const stamp: StampName =
    status?.state === "Active" ? "CLEARED" : status?.state === "Cancelled" ? "CANCELLED" : slip.stamp;
  const first = useRef(stamp);
  const note = {
    Holding: <p className="typed">{seconds ? `about ${spellSeconds(seconds)} to go` : "until the next ledger"}, until ledger {until?.toLocaleString("en-US")}</p>,
    AwaitingApproval: <p>until the guardian says yes</p>,
    Active: <p>They can be paid now.</p>,
    Cancelled: <p>The guardian said no.</p>,
    Absent: undefined,
  }[status?.state ?? "Absent"];
  return (
    <Slip slip={slip} stamp={stamp} land={fresh || stamp !== first.current}>
      {note}
    </Slip>
  );
}

export const glide = (): ScrollBehavior => (matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth");

/** When a new slip lands: the sound of the stamp, and on a small screen, a look at it. */
export function useStampLanding(newest: string | undefined): void {
  const last = useRef(newest);
  const { ready } = useStore();
  const settled = useRef(false);
  useEffect(() => {
    const isNew = settled.current && newest !== undefined && newest !== last.current;
    last.current = newest;
    settled.current ||= ready;
    if (!isNew) return;
    const timer = setTimeout(thump, 300);
    if (matchMedia("(max-width: 1000px)").matches) {
      document.querySelector(".pad > li")?.scrollIntoView({ behavior: glide(), block: "center" });
    }
    return () => clearTimeout(timer);
  }, [newest, ready]);
}

/** The pad: newest slip on top. */
export function Pad({ slips, empty }: { slips: SlipData[]; empty: ReactNode }) {
  const seen = useRef<Set<string>>(undefined);
  const { ready } = useStore();
  // Slips from before a reload do not land again.
  if (ready) seen.current ??= new Set(slips.map(({ id }) => id));
  const asked = new Set<string>();
  const [top] = slips;
  const news = top && seen.current?.has(top.id) === false ? `${top.stamp}: ${top.title}. ${top.error ?? ""}` : "";
  return (
    <>
    <p className="hidden" role="status">{news}</p>
    {!slips.length && <div className="pad pad--empty">{empty}</div>}
    <ol className="pad">
      {slips.map((slip) => {
        const latest = Boolean(slip.address && slip.stamp === "HOLDING" && !asked.has(slip.address));
        if (latest) asked.add(slip.address!);
        return <LiveSlip key={slip.id} slip={slip} latest={latest} fresh={seen.current?.has(slip.id) === false} />;
      })}
    </ol>
    </>
  );
}
