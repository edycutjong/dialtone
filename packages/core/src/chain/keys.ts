/** Who may sign for a smart account, and how they do it. */
import { Address, Keypair, StrKey, xdr } from "@stellar/stellar-sdk";
import { computeEntryAuthDigest } from "smart-account-kit";
import { OPENZEPPELIN, PASSPHRASE } from "./network.ts";
import * as sc from "./scval.ts";

/** A P-256 key inside the guardian's device. It asks them before every signature. */
export interface Passkey {
  /** The public key, uncompressed (65 bytes), and then the credential's id. */
  readonly keyData: Uint8Array;
  sign(digest: Uint8Array): Promise<Uint8Array>;
}
export type AccountKey = Keypair | Passkey;

/** A signature by `keys`, claimed under one of the account's context rules. */
export interface SignAs {
  account: string;
  ruleId: number;
  keys: readonly AccountKey[];
}

export interface Call {
  contract: string;
  fn: string;
  args: xdr.ScVal[];
}

/** A key as the account stores it: a verifier contract and a public key. */
export const signerOf = (key: AccountKey) =>
  key instanceof Keypair
    ? sc.variant("External", sc.address(OPENZEPPELIN.ed25519Verifier), sc.bytes(key.rawPublicKey()))
    : sc.variant("External", sc.address(OPENZEPPELIN.webauthnVerifier), sc.bytes(key.keyData));

/** A public key as people read it: G... for Ed25519, hexadecimal for a passkey. */
export const nameOfKey = (publicKey: Uint8Array) =>
  publicKey.length === 32
    ? StrKey.encodeEd25519PublicKey(Buffer.from(publicKey))
    : Buffer.from(publicKey.subarray(0, 65)).toString("hex");

/**
 * Authorizes exactly one call. The keys sign a digest of the call, the
 * account, the rule id and an expiry, so the signature is good for nothing
 * else.
 */
export async function authorize(
  call: Call,
  as: SignAs,
  expiresAt: number,
): Promise<xdr.SorobanAuthorizationEntry> {
  const nonce = crypto.getRandomValues(new BigInt64Array(1))[0]!;
  const entry = (signature: xdr.ScVal) =>
    new xdr.SorobanAuthorizationEntry({
      credentials: xdr.SorobanCredentials.sorobanCredentialsAddress(
        new xdr.SorobanAddressCredentials({
          address: new Address(as.account).toScAddress(),
          nonce,
          signatureExpirationLedger: expiresAt,
          signature,
        }),
      ),
      rootInvocation: new xdr.SorobanAuthorizedInvocation({
        function: xdr.SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeContractFn(
          new xdr.InvokeContractArgs({
            contractAddress: new Address(call.contract).toScAddress(),
            functionName: call.fn,
            args: call.args,
          }),
        ),
        subInvocations: [],
      }),
    });

  const { authDigest } = computeEntryAuthDigest(
    PASSPHRASE,
    entry(sc.none()),
    expiresAt,
    [as.ruleId],
    "preimage-v1",
  );
  const signatures: [xdr.ScVal, xdr.ScVal][] = [];
  // One after another: a device shows one passkey prompt at a time.
  for (const key of as.keys) signatures.push([signerOf(key), sc.bytes(await key.sign(authDigest))]);
  return entry(
    sc.struct({ context_rule_ids: sc.vec(sc.u32(as.ruleId)), signers: sc.map(signatures) }),
  );
}
