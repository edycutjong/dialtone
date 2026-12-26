/** Who may sign for a smart account, and how they do it. */
import { randomBytes } from "node:crypto";
import { Address, type Keypair, xdr } from "@stellar/stellar-sdk";
import { computeEntryAuthDigest } from "smart-account-kit";
import { OPENZEPPELIN, PASSPHRASE } from "./network.ts";
import * as sc from "./scval.ts";

/** A signature by `keys`, claimed under one of the account's context rules. */
export interface SignAs {
  account: string;
  ruleId: number;
  keys: readonly Keypair[];
}

export interface Call {
  contract: string;
  fn: string;
  args: xdr.ScVal[];
}

/** An Ed25519 key as the account stores it: a verifier contract and a public key. */
export const signerOf = (key: Keypair) =>
  sc.variant("External", sc.address(OPENZEPPELIN.ed25519Verifier), sc.bytes(key.rawPublicKey()));

/**
 * Authorizes exactly one call. The keys sign a digest of the call, the
 * account, the rule id and an expiry, so the signature is good for nothing
 * else.
 */
export function authorize(call: Call, as: SignAs, expiresAt: number): xdr.SorobanAuthorizationEntry {
  const nonce = randomBytes(8).readBigInt64BE();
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
  return entry(
    sc.struct({
      context_rule_ids: sc.vec(sc.u32(as.ruleId)),
      signers: sc.map(as.keys.map((key) => [signerOf(key), sc.bytes(key.sign(authDigest))])),
    }),
  );
}
