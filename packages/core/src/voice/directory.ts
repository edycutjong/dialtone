/**
 * Payee codes. Nobody can read a 56-character address over the phone, so a
 * payee gets six digits to pass on instead.
 *
 * A code only names an address. Using one asks for a new payee, and a new
 * payee has to wait like any other.
 */

export interface Listing {
  address: string;
  /** What the payee calls themselves. The caller never hears this: it proves nothing. */
  claims: string;
  expiresAt: number;
}

/** Where codes are kept: a Map here, the browser's storage on the web. */
export interface CodeStore {
  get(code: string): Listing | undefined;
  set(code: string, listing: Listing): unknown;
}

const LIFETIME_MS = 60 * 60 * 1_000;

export class Directory {
  private readonly store: CodeStore;
  private readonly now: () => number;
  constructor(store: CodeStore = new Map(), now: () => number = Date.now) {
    this.store = store;
    this.now = now;
  }

  issue(address: string, claims: string): string {
    for (let tries = 0; tries < 100; tries++) {
      const digits = String(randomBelow100000()).padStart(5, "0");
      const code = digits + checkDigit(digits);
      if (this.find(code)) continue;
      this.store.set(code, { address, claims, expiresAt: this.now() + LIFETIME_MS });
      return code;
    }
    throw new Error("No free payee code");
  }

  find(code: string): Listing | undefined {
    const listing = this.store.get(code);
    return listing && listing.expiresAt > this.now() ? listing : undefined;
  }
}

/** Every number is equally likely: 17 random bits, drawn again if they are too large. */
function randomBelow100000(): number {
  for (;;) {
    const drawn = crypto.getRandomValues(new Uint32Array(1))[0]! >>> 15;
    if (drawn < 100_000) return drawn;
  }
}

// Damm's table. It catches every single wrong digit and every swap of two neighbours.
const DAMM = [
  "0317598642", "7092154863", "4206871359", "1750983426", "6123045978",
  "3674209581", "5869720134", "8945362017", "9438617205", "2581436790",
];

export const checkDigit = (digits: string): string =>
  [...digits].reduce((carry, digit) => DAMM[Number(carry)]![Number(digit)]!, "0");

/** Whether the code could exist: false means a digit was mistyped. */
export const isWellFormed = (code: string): boolean => /^\d{6}$/.test(code) && checkDigit(code) === "0";
