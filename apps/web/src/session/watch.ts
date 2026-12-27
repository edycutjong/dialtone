/** Follows one account from a device that has none of its keys. */
import { type Announced, type Book, Chain, DevicePasskey, Line, type PayeeStatus } from "@dialtone/core/chain";
import { StrKey } from "@stellar/stellar-sdk";
import { contracts } from "./contracts.ts";
import type { Watched } from "./link.ts";

export interface Waiting {
  address: string;
  /** Missing if only the guardian's yes ends the wait. */
  until: number | undefined;
}

export interface Seen {
  ledger: number;
  at: number;
  rules: Book;
  balance: bigint;
  waiting: Waiting[];
  /** Newest first. */
  feed: Announced[];
  /** Nothing is missing from the feed. */
  complete: boolean;
  /** The account belongs to a passkey, so whoever has that passkey can decide here. */
  passkey: boolean;
}

export class Watch {
  private readonly line: Line;
  private readonly from: number;
  private funded: Promise<Chain> | undefined;

  constructor({ account, from }: Watched) {
    if (!StrKey.isValidContract(account)) throw new Error("That is not an account");
    this.line = new Line(Chain.readOnly(), contracts, account);
    this.from = from;
  }

  async look(): Promise<Seen> {
    const { line } = this;
    const [ledger, pending, rules, balance, keyData, news] = await Promise.all([
      line.chain.ledger(),
      line.pending(),
      line.rules(),
      line.balanceOf(line.account),
      line.guardianPasskey(),
      // The network forgets events after about a week. The page can do without them.
      line.announced(this.from).catch(() => ({ feed: [], complete: false, startLost: false })),
    ]);
    const states = await Promise.all(pending.map((address) => line.status(address)));
    const waiting = pending.flatMap((address, i): Waiting[] => {
      const status = states[i] as PayeeStatus;
      if (status.state === "Holding") return [{ address, until: status.until }];
      return status.state === "AwaitingApproval" ? [{ address, until: undefined }] : [];
    });
    this.line.owners = keyData ? [new DevicePasskey(keyData)] : [];
    // Ahead of the click: a phone lets a page ask for the passkey only right after one.
    if (keyData && waiting.length) void this.fund().catch(() => {});
    return { ledger, at: Date.now(), rules, balance, waiting, feed: news.feed.toReversed(), complete: news.complete, passkey: keyData !== undefined };
  }

  /** Cancels a payee, or everybody who waits. This device's passkey has to sign it. */
  async cancel(address: string | undefined, shown: readonly string[]): Promise<{ hash: string; ledger: number }> {
    const { contracts: at, account, owners } = this.line;
    if (!owners.length) throw new Error("This account does not belong to a passkey");
    const line = new Line(await this.fund(), at, account, owners);
    return address ? line.cancel(address) : line.cancelAll(shown);
  }

  /** A fee payer of this device's own. It has no say over the account. */
  private fund(): Promise<Chain> {
    this.funded ??= Chain.open().catch((error) => {
      this.funded = undefined;
      throw error;
    });
    return this.funded;
  }
}
