/** Follows what contracts announce about one address, and asks only for what is new. */
import { type rpc, scValToNative, type xdr } from "@stellar/stellar-sdk";

/** Something a contract announced. */
export interface Announced {
  id: string;
  name: string;
  /** The rest of the topics, and the data, in plain values. */
  topics: string[];
  data: unknown;
  ledger: number;
  hash: string;
}

export interface EventSource {
  getEvents(request: rpc.Api.GetEventsRequest): Promise<rpc.Api.GetEventsResponse>;
  getHealth(): Promise<{ oldestLedger: number }>;
}

const LIMIT = 200;
/** The oldest ledger goes away while we ask for it. */
const MARGIN = 20;
/** A cursor starts with the ledger, in the high half of a number. */
const ledgerOf = (cursor: string) => Number(BigInt(cursor.split("-")[0]!) >> 32n);

/**
 * One request reads 10,000 ledgers at most, about 14 hours. An older account needs
 * more than one, or its newest events stay out. The network keeps a week.
 */
export class News {
  /** It has read everything once, up to now. */
  caughtUp = false;
  /** The network had forgotten the start before we could ask. */
  startLost = false;
  private readonly heard: Announced[] = [];
  private cursor: string | undefined;
  private reading: Promise<Announced[]> | undefined;
  private readonly source: EventSource;
  private readonly contracts: string[];
  private readonly about: xdr.ScVal;
  private readonly from: number;

  /** The first topic is the event's name, and the second has to be `about`. */
  constructor(source: EventSource, contracts: string[], about: xdr.ScVal, from: number) {
    this.source = source;
    this.contracts = contracts;
    this.about = about;
    this.from = from;
  }

  /** Everything so far, oldest first. Once it has something, a failure only means nothing new. */
  read(): Promise<Announced[]> {
    this.reading ??= this.catchUp()
      .catch((error) => {
        if (!this.cursor) throw error;
        this.caughtUp = false;
      })
      .then(() => [...this.heard])
      .finally(() => (this.reading = undefined));
    return this.reading;
  }

  /** What it knows after a moment. An account of a week can take most of a minute the first time. */
  soon(ms: number): Promise<Announced[]> {
    const late = new Promise((resolve) => setTimeout(resolve, ms)).then(() => [...this.heard]);
    return Promise.race([this.read(), late]);
  }

  private async catchUp(): Promise<void> {
    const filters = [{ type: "contract" as const, contractIds: this.contracts, topics: [["*", this.about.toXdr("base64"), "**"]] }];
    for (;;) {
      const oldest = this.cursor ? 0 : (await this.source.getHealth()).oldestLedger + MARGIN;
      const { events, cursor, latestLedger } = await this.source.getEvents(
        this.cursor ? { cursor: this.cursor, filters, limit: LIMIT } : { startLedger: Math.max(this.from, oldest), filters, limit: LIMIT },
      );
      if (oldest > this.from) this.startLost = true;
      for (const { id, topic, value, ledger, txHash } of events) {
        const [name, ...rest] = topic.map((one) => String(scValToNative(one)));
        this.heard.push({ id, name: name!, topics: rest, data: scValToNative(value), ledger, hash: txHash });
      }
      this.cursor = cursor;
      if (events.length < LIMIT && ledgerOf(cursor) >= latestLedger) return void (this.caughtUp = true);
    }
  }
}
