/**
 * The account opened in this browser, kept in the browser's storage so that a
 * reload, or a second window, finds it. The keys guard test money only. Once
 * the guardian moves to a passkey, no guardian key is stored here.
 */
import type { Label, Listing } from "@dialtone/core/voice";

export const PEOPLE = ["Mama", "Kevin", "Eve", "Thief"] as const;
export type Person = (typeof PEOPLE)[number];

/** For a payee who was asked for somewhere else: the account keeps addresses, not names. */
export const UNNAMED = "someone new";

export type Stamp = "CLEARED" | "HOLDING" | "REFUSED" | "CANCELLED" | "APPROVED" | "NOT SENT" | "UNCONFIRMED";

/** One thing that was asked of the account, and what it said. */
export interface Slip {
  id: string;
  by: "phone" | "guardian" | "thief";
  did: "pay" | "add" | "decide" | "tamper";
  title: string;
  stamp: Stamp;
  /** Whose slip it is, for a new payee. */
  address?: string;
  /** The contract's own error. */
  error?: string;
  code?: number;
  /** The transaction. Missing if nothing reached the ledger. */
  hash?: string;
  ledger?: number;
  until?: number;
  note?: string;
}

export interface OpeningStep {
  what: string;
  hash?: string;
  ledger?: number;
}

export interface AccountRecord {
  version: 1;
  /** The registry it was opened against. After a new deployment it is of no use. */
  registry: string;
  account: string;
  openedAt: number;
  phoneSecret: string;
  /** The guardian's keys. Both have to sign only while a passkey takes over. */
  guardian: {
    secret?: string;
    passkey?: string;
    /** Made, and maybe on the account: the answer has not come yet. Kept first, so that a lost answer cannot lock anybody out. */
    trying?: string;
  };
  people: Record<Person, string>;
  /** What each address was called when it was asked for. */
  names: Record<string, string>;
  labels: Label[];
  codes: Record<string, Listing>;
  slips: Slip[];
  steps: OpeningStep[];
  /** What an allowed guardian's call looks like. See `Chain.attempt`. */
  ownerTemplate: string;
}

const KEY = "dialtone.account";

export function readRecord(): AccountRecord | undefined {
  try {
    const record = JSON.parse(localStorage.getItem(KEY) ?? "null") as AccountRecord | null;
    return record?.version === 1 ? record : undefined;
  } catch {
    return undefined;
  }
}
export function writeRecord(record: AccountRecord | undefined): void {
  if (record) localStorage.setItem(KEY, JSON.stringify(record));
  else localStorage.removeItem(KEY);
}

/** Tells when another window changed the account. */
export function onOtherWindow(changed: () => void): void {
  window.addEventListener("storage", ({ key }) => key === KEY && changed());
}
