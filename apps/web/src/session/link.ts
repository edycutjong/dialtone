/**
 * The link a guardian opens on another device. It names the account and the
 * ledger it was opened in, both public, and holds no key. They come after the
 * #, which a browser never sends to a server.
 */
export interface Watched {
  account: string;
  /** Where to start reading what happened. */
  from: number;
}

export const watchLink = (origin: string, { account, from }: Watched): string => `${origin}/watch#${account}.${from}`;

export function readLink(hash: string): Watched | undefined {
  const [, account, from] = /^#(C[A-Z2-7]{55})\.(\d{1,10})$/.exec(hash) ?? [];
  return account && from ? { account, from: Number(from) } : undefined;
}
