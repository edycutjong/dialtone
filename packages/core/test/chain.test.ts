import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { Keypair, StrKey, xdr } from "@stellar/stellar-sdk";
import {
  authorize,
  errorName,
  findRefusal,
  OPENZEPPELIN,
  saltForRunningFirst,
  sc,
  signerOf,
} from "../src/chain/index.ts";

const root = new URL("../../../", import.meta.url);
const read = (path: string) => readFileSync(new URL(path, root));

test("every contract error has the name the contract gives it", () => {
  for (const contract of ["payee-registry", "payee-cooloff"]) {
    const source = read(`contracts/${contract}/src/lib.rs`).toString();
    const errors = [...source.matchAll(/^ {4}(\w+) = (4\d{3}),$/gm)];
    assert.ok(errors.length >= 11, contract);
    for (const [, name, code] of errors) assert.equal(errorName(Number(code)), name);
  }
});

test("the deployed contracts are the ones in contracts/wasm", () => {
  const { contracts, openzeppelin } = JSON.parse(read("deployments/testnet.json").toString());
  const sha256 = (file: string) =>
    createHash("sha256").update(read(`contracts/wasm/${file}`)).digest("hex");
  assert.equal(contracts.payeeRegistry.wasmHash, sha256("payee_registry.wasm"));
  assert.equal(contracts.payeeCooloff.wasmHash, sha256("payee_cooloff.wasm"));
  assert.equal(OPENZEPPELIN.accountWasmHash, sha256("openzeppelin/smart_account.wasm"));
  assert.deepEqual(openzeppelin, { ...OPENZEPPELIN });
});

test("the deployed policy runs before the spending limit", () => {
  const { contracts } = JSON.parse(read("deployments/testnet.json").toString());
  const [policy, limit] = [contracts.payeeCooloff.id, OPENZEPPELIN.spendingLimit].map((id) =>
    StrKey.decodeContract(id),
  );
  assert.ok(Buffer.compare(policy!, limit!) < 0);
  assert.equal(saltForRunningFirst(Keypair.random().publicKey()).length, 32);
});

const event = (contractId: string | null, ...topics: xdr.ScVal[]) =>
  new xdr.DiagnosticEvent({
    inSuccessfulContractCall: false,
    event: new xdr.ContractEvent({
      ext: xdr.ExtensionPoint.fromXdr(new Uint8Array(4)),
      contractId: contractId === null ? null : new xdr.ContractId(StrKey.decodeContract(contractId)),
      type: xdr.ContractEventType.diagnostic,
      body: xdr.ContractEventBody.v0(new xdr.ContractEventV0({ topics, data: xdr.ScVal.scvVoid() })),
    }),
  });
const contractError = (code: number) => xdr.ScVal.scvError(xdr.ScError.sceContract(code));

test("a refusal is the first contract error, and the contract that raised it", () => {
  const { ed25519Verifier, spendingLimit } = OPENZEPPELIN;
  const events = [
    event(null, sc.symbol("fn_call")),
    event(ed25519Verifier, sc.symbol("error"), contractError(4150)),
    event(spendingLimit, sc.symbol("error"), contractError(3221)),
  ];
  assert.deepEqual(findRefusal(events), {
    code: 4150,
    name: "PayeeStillHolding",
    contract: ed25519Verifier,
  });
  assert.equal(findRefusal(events.slice(2))?.name, "SpendingLimitExceeded");
  assert.equal(findRefusal([event(null, contractError(9_999))])?.name, "#9999");
  assert.equal(findRefusal(events.slice(0, 1)), undefined);
});

test("a signature names one call, one rule and one signer", () => {
  const key = Keypair.random();
  const account = OPENZEPPELIN.spendingLimit;
  const call = { contract: OPENZEPPELIN.ed25519Verifier, fn: "transfer", args: [sc.u32(1)] };
  const entry = authorize(call, { account, ruleId: 1, keys: [key] }, 500);

  assert.equal(entry.rootInvocation.subInvocations.length, 0);
  assert.ok(entry.credentials.type === "sorobanCredentialsAddress");
  const { signature, signatureExpirationLedger } = entry.credentials.address;
  assert.equal(signatureExpirationLedger, 500);
  assert.ok(signature.type === "scvMap" && signature.map);
  const [rules, signers] = signature.map;
  assert.equal(rules?.val.toXdr("base64"), sc.vec(sc.u32(1)).toXdr("base64"));
  assert.ok(signers?.val.type === "scvMap" && signers.val.map);
  assert.equal(signers.val.map.length, 1);
  assert.equal(signers.val.map[0]?.key.toXdr("base64"), signerOf(key).toXdr("base64"));
});
