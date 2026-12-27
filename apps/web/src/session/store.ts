/** What the pages show. The Stellar code behind it loads only when it is needed. */
import { useSyncExternalStore } from "react";
import type { Announced, Book, PayeeStatus } from "@dialtone/core/chain";
import type { Intent, Reply } from "@dialtone/core/voice";
import { type AccountRecord, type OpeningStep, readRecord } from "./record.ts";

export interface Call {
  /** What the caller said or pressed last. */
  said?: string;
  line: string;
  next: Reply["next"];
  /** What was understood so far. */
  heard?: Intent;
  /** Goes up with every answer, so that each is spoken once. */
  turn: number;
}

export interface State {
  /** Whether the browser's storage was read. The server cannot know what is in it. */
  ready: boolean;
  record?: AccountRecord | undefined;
  opening?: OpeningStep[] | undefined;
  call?: Call | undefined;
  /** What the page waits for the ledger to answer. */
  busy?: string | undefined;
  problem?: string | undefined;
  ledger: number;
  ledgerSeenAt: number;
  payees: Record<string, PayeeStatus>;
  rules?: Book | undefined;
  /** In stroops, read from the ledger. */
  balance?: bigint | undefined;
  spent?: bigint | undefined;
  stolen?: bigint | undefined;
  feed: Announced[];
  /** Why the list of payees may be short: the events were not all read, or the oldest are gone. */
  gap?: "reading" | "forgotten" | undefined;
}

let state: State = { ready: false, ledger: 0, ledgerSeenAt: 0, payees: {}, feed: [] };
const listeners = new Set<() => void>();

export const getState = () => state;
export function setState(change: Partial<State>): void {
  state = { ...state, ...change };
  for (const listener of listeners) listener();
}
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};
export const useStore = () => useSyncExternalStore(subscribe, getState, getState);

const load = async () => {
  await import("./buffer.ts");
  const { Session } = await import("./session.ts");
  return new Session();
};
let loading: ReturnType<typeof load> | undefined;
/** The one object that talks to Stellar. */
export const session = () => (loading ??= load().catch((error: unknown) => {
  // Not kept: the next try asks again.
  loading = undefined;
  throw error;
}));

/** Runs an action on the session, and shows what went wrong instead of throwing. */
export async function act(work: (one: Awaited<ReturnType<typeof load>>) => Promise<unknown>): Promise<void> {
  setState({ problem: undefined });
  try {
    await work(await session());
  } catch (error) {
    console.warn(error);
    setState({ problem: explain(error), busy: undefined });
  }
}

export function explain(error: unknown): string {
  const { name, message } = error as Error;
  if (name === "NotAllowedError") {
    const { secret, passkey } = getState().record?.guardian ?? {};
    return secret && passkey
      ? "Your device did not use the passkey. It is on the account now, next to the old key, and every decision needs both. To finish, press “Finish the switch”."
      : "Your device did not use the passkey. Nothing was changed.";
  }
  if (name === "Unconfirmed" || /result is unknown/.test(message)) {
    return "It was sent, but the network did not say what became of it. Look at the feed before you try again.";
  }
  // Chrome, Firefox and Safari each word this their own way.
  if (/dynamically imported module|importing a module script failed/i.test(message)) return "Part of this page did not load. Reload the page, and try again.";
  if (/fetch|network|timed? ?out|socket|\b50[234]\b/i.test(message)) return "Stellar testnet did not answer. Wait a moment, and try again.";
  return `That did not work. Try again. (${message})`;
}

/** Picks up the account this browser had open, if any. */
export function restore(): void {
  const record = readRecord();
  setState({ ready: true, record });
  if (record) void act((one) => one.resume());
}
