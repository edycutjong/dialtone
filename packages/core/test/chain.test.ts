import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import {
  Account,
  Keypair,
  Networks,
  Operation,
  StrKey,
  TransactionBuilder,
  xdr,
} from "@stellar/stellar-sdk";
import { computeEntryAuthDigest } from "smart-account-kit";
import {
  authorize,
  type Call,
  contractIdFor,
  errorName,
  findRefusal,
  OPENZEPPELIN,
  readTransaction,
  recordCall,
  saltForRunningFirst,
  sc,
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

test("the recorded WASM hashes are the ones of the files in contracts/wasm", () => {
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

  const deployer = Keypair.random().publicKey();
  for (let i = 0; i < 5; i++) {
    const id = StrKey.decodeContract(contractIdFor(deployer, saltForRunningFirst(deployer)));
    assert.ok(Buffer.compare(id, limit!) < 0);
  }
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

test("a signature is good for one call, under one rule, until one ledger", async () => {
  const key = Keypair.random();
  const account = OPENZEPPELIN.spendingLimit;
  const call: Call = {
    contract: OPENZEPPELIN.ed25519Verifier,
    fn: "transfer",
    args: [sc.u32(1)],
  };
  const signed = await authorize(call, { account, ruleId: 1, keys: [key] }, 500);
  assert.ok(signed.credentials.type === "sorobanCredentialsAddress");
  const { nonce, signature } = signed.credentials.address;
  const bytes = signatureBytes(signature);

  /** Is the signature valid for the same call with these changes? */
  const validFor = async (change: Partial<Call>, ruleId = 1, expiresAt = 500) => {
    const entry = await authorize({ ...call, ...change }, { account, ruleId, keys: [] }, expiresAt);
    assert.ok(entry.credentials.type === "sorobanCredentialsAddress");
    const { address, signature: unsigned } = entry.credentials.address;
    const sameNonce = new xdr.SorobanAuthorizationEntry({
      rootInvocation: entry.rootInvocation,
      credentials: xdr.SorobanCredentials.sorobanCredentialsAddress(
        new xdr.SorobanAddressCredentials({
          address,
          nonce,
          signatureExpirationLedger: expiresAt,
          signature: unsigned,
        }),
      ),
    });
    const { authDigest } = computeEntryAuthDigest(
      Networks.TESTNET,
      sameNonce,
      expiresAt,
      [ruleId],
      "preimage-v1",
    );
    return key.verify(authDigest, bytes);
  };

  assert.ok(await validFor({}));
  assert.ok(!(await validFor({ args: [sc.u32(2)] })));
  assert.ok(!(await validFor({ fn: "approve" })));
  assert.ok(!(await validFor({ contract: OPENZEPPELIN.spendingLimit })));
  assert.ok(!(await validFor({}, 2)));
  assert.ok(!(await validFor({}, 1, 501)));
});

function signatureBytes(payload: xdr.ScVal): Uint8Array {
  assert.ok(payload.type === "scvMap");
  const signers = payload.map?.[1]?.val;
  assert.ok(signers?.type === "scvMap");
  const signature = signers.map?.[0]?.val;
  assert.ok(signature?.type === "scvBytes");
  return signature.bytes.toBytes();
}

test("a transaction reads back as the call that was planned", async () => {
  const [payer, phone] = [Keypair.random(), Keypair.random()];
  const account = OPENZEPPELIN.spendingLimit;
  const contract = OPENZEPPELIN.ed25519Verifier;
  const args = [sc.address(account), sc.address(payer.publicKey()), sc.i128(50_000_000n)];
  const call = { contract, fn: "transfer", args };
  for (const keys of [[phone], []]) {
    const as = { account, ruleId: 1, keys };
    const tx = new TransactionBuilder(new Account(payer.publicKey(), "1"), {
      fee: "100",
      networkPassphrase: Networks.TESTNET,
    })
      .addOperation(
        Operation.invokeContractFunction({
          contract,
          function: call.fn,
          args,
          auth: [await authorize(call, as, 500)],
        }),
      )
      .setTimeout(0)
      .build();
    const read = readTransaction(tx.toXdr());
    assert.equal(read.hash, Buffer.from(tx.hash()).toString("hex"));
    assert.deepEqual(read.call, recordCall(call, as));
    assert.deepEqual(read.call.args, [account, payer.publicKey(), "50000000"]);
  }
});
