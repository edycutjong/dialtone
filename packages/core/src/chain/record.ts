/** Writes a signed call down in plain values, from the plan or from a transaction. */
import {
  Address,
  scValToNative,
  TransactionBuilder,
  type xdr,
} from "@stellar/stellar-sdk";
import { type Call, nameOfKey, type SignAs } from "./keys.ts";
import { PASSPHRASE } from "./network.ts";

export interface CallRecord {
  contract: string;
  fn: string;
  args: string[];
  /** The account whose authorization the call carries. */
  account: string;
  /** The context rule it was signed under. */
  ruleId: number;
  /** Public keys that signed. See {@link nameOfKey}. */
  signers: string[];
}

export const recordCall = (call: Call, as: SignAs): CallRecord => ({
  contract: call.contract,
  fn: call.fn,
  args: call.args.map(plain),
  account: as.account,
  ruleId: as.ruleId,
  signers: as.keys.map((key) => nameOfKey("keyData" in key ? key.keyData : key.rawPublicKey())).sort(),
});

/** Reads the call out of a transaction, and the hash that names exactly that transaction. */
export function readTransaction(envelope: string): { hash: string; call: CallRecord } {
  const tx = TransactionBuilder.fromXdr(envelope, PASSPHRASE);
  const operation = tx.operations[0];
  if (operation?.type !== "invokeHostFunction" || operation.func.type !== "hostFunctionTypeInvokeContract") {
    throw new Error("not a contract call");
  }
  const { contractAddress, functionName, args } = operation.func.invokeContract;
  const credentials = operation.auth?.[0]?.credentials;
  if (credentials?.type !== "sorobanCredentialsAddress") throw new Error("not signed by an account");
  const { address, signature } = credentials.address;
  return {
    hash: Buffer.from(tx.hash()).toString("hex"),
    call: {
      contract: Address.fromScAddress(contractAddress).toString(),
      fn: functionName.toString(),
      args: args.map(plain),
      account: Address.fromScAddress(address).toString(),
      ruleId: (scValToNative(field(signature, "context_rule_ids")) as number[])[0]!,
      signers: signerKeys(field(signature, "signers")),
    },
  };
}

function field(payload: xdr.ScVal, name: string): xdr.ScVal {
  const entries = payload.type === "scvMap" ? (payload.map ?? []) : [];
  const found = entries.find(({ key }) => scValToNative(key) === name);
  if (!found) throw new Error(`not a smart account signature: no ${name}`);
  return found.val;
}

/** The keys of a map from `External(verifier, public key)` to a signature. */
function signerKeys(signers: xdr.ScVal): string[] {
  const entries = signers.type === "scvMap" ? (signers.map ?? []) : [];
  return entries
    .map(({ key }) => nameOfKey((scValToNative(key) as Uint8Array[])[2]!))
    .sort();
}

const plain = (value: xdr.ScVal) => String(scValToNative(value));
