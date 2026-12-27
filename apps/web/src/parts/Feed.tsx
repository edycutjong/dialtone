/** What the account did, as its contracts announced it. */
import type { Announced } from "@dialtone/core/chain";
import { explorer } from "../facts.ts";

/** The contracts' own events, in words. */
function tell(event: Announced, nameOf: (address: string) => string): string | undefined {
  const name = nameOf(event.topics[1] ?? "");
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
    case "pending_cleared": return `The guardian cancelled everyone who was waiting: ${field("cancelled")}`;
    case "hold_restarted": return `A new hold started for ${name}`;
    case "delay_set": return `The wait is now ${Number(field("delay_ledgers")).toLocaleString("en-US")} ledgers`;
    case "veto_set": return field("on") === "true" ? "New payees now wait for the guardian’s OK" : "New payees now clear after the hold";
    case "book_initialised": return "The list of payees was started";
    default: return undefined;
  }
}

export function Feed({ feed, nameOf, empty }: { feed: Announced[]; nameOf: (address: string) => string; empty: string }) {
  const told = feed.map((event) => ({ event, text: tell(event, nameOf) })).filter(({ text }) => text);
  if (!told.length) return <p className="small">{empty}</p>;
  return (
    <ol className="feed">
      {told.map(({ event, text }) => (
        <li key={event.id}>
          <span className="typed">{event.ledger.toLocaleString("en-US")}</span>
          <span>{text}</span>
          <a className="typed hash" href={explorer.tx(event.hash)} target="_blank" rel="noreferrer" aria-label={`…${event.hash.slice(-4)}, the transaction: ${text}`}>…{event.hash.slice(-4)}</a>
        </li>
      ))}
    </ol>
  );
}
