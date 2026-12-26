/** Builders for the contract types our calls use, in Soroban's encoding. */
import { nativeToScVal, scvSortedMap, xdr } from "@stellar/stellar-sdk";

export const address = (value: string) => nativeToScVal(value, { type: "address" });
export const u32 = (value: number) => xdr.ScVal.scvU32(value);
export const i128 = (value: bigint) => nativeToScVal(value, { type: "i128" });
export const bool = (value: boolean) => xdr.ScVal.scvBool(value);
export const bytes = (value: Uint8Array) => xdr.ScVal.scvBytes(value);
export const string = (value: string) => nativeToScVal(value, { type: "string" });
export const symbol = (value: string) => xdr.ScVal.scvSymbol(value);
export const vec = (...items: xdr.ScVal[]) => xdr.ScVal.scvVec(items);
export const none = () => xdr.ScVal.scvVoid();

/** A map in the key order the host requires. */
export const map = (entries: [xdr.ScVal, xdr.ScVal][]) =>
  scvSortedMap(entries.map(([key, val]) => new xdr.ScMapEntry({ key, val })));

/** A `#[contracttype]` struct. */
export const struct = (fields: Record<string, xdr.ScVal>) =>
  map(Object.entries(fields).map(([name, val]) => [symbol(name), val]));

/** A `#[contracttype]` enum variant. */
export const variant = (name: string, ...values: xdr.ScVal[]) => vec(symbol(name), ...values);
