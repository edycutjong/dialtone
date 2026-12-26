import assert from "node:assert/strict";
import { test } from "node:test";
import { Keypair, xdr } from "@stellar/stellar-sdk";
import { type Chain, CallRefused, Line, NotRefused, PhoneTeller, type Refusal } from "../src/chain/index.ts";
import deployment from "../../../deployments/testnet.json" with { type: "json" };

const registry = deployment.contracts.payeeRegistry.id;
const contracts = { registry, cooloff: deployment.contracts.payeeCooloff.id, token: deployment.token.id };
const payee = Keypair.random().publicKey();
const holding: Refusal = { code: 4150, name: "PayeeStillHolding", contract: contracts.cooloff };
const receipt = { hash: "aa", ledger: 7, value: xdr.ScVal.scvU32(19) };

/** A teller whose network gives these answers, in order. */
function tellerWith(calls: (object | Error)[], attempts: (object | Error)[] = []) {
  const next = (answers: (object | Error)[]) => async () => {
    const answer = answers.shift();
    if (!answer || answer instanceof Error) throw answer ?? new Error("one call too many");
    return answer;
  };
  const chain = { call: next(calls), attempt: next(attempts) } as unknown as Chain;
  return new PhoneTeller(new Line(chain, contracts, registry, [Keypair.random()], Keypair.random()));
}

test("a request for a new payee says when the hold ends", async () => {
  const outcome = await tellerWith([receipt]).propose(payee);
  assert.deepEqual(outcome, { accepted: true, hash: "aa", ledger: 7, until: 19 });
});

test("a refusal goes on the ledger once an allowed payment has shown the way", async () => {
  const teller = tellerWith(
    [new CallRefused("transfer", holding, ""), receipt, new CallRefused("transfer", holding, "")],
    [{ ...holding, hash: "bb", ledger: 9 }],
  );
  const refused = { accepted: false, error: "PayeeStillHolding", code: 4150 };
  assert.deepEqual(await teller.pay(payee, 1n), refused, "no hash is claimed when nothing was sent");
  await teller.pay(payee, 1n);
  assert.deepEqual(await teller.pay(payee, 1n), { ...refused, hash: "bb", ledger: 9 });
});

test("without an earlier payment, an allowed one is rehearsed to show the way", async () => {
  const rehearsed: string[] = [];
  const chain = {
    call: async () => {
      throw new CallRefused("transfer", holding, "");
    },
    rehearse: async (call: { args: xdr.ScVal[] }) => (rehearsed.push(String(call.args[1])), { resources: {} }),
    attempt: async () => ({ ...holding, hash: "dd", ledger: 9 }),
  } as unknown as Chain;
  const known = Keypair.random().publicKey();
  const teller = new PhoneTeller(new Line(chain, contracts, registry, [Keypair.random()], Keypair.random()), { known });
  for (let i = 0; i < 2; i++) assert.equal((await teller.pay(payee, 1n)).hash, "dd");
  assert.equal(rehearsed.length, 1, "and kept for the next time");
});

test("a payment that lands because the hold just ended is reported as paid", async () => {
  const teller = tellerWith(
    [receipt, new CallRefused("transfer", holding, "")],
    [new NotRefused("transfer", { hash: "cc", ledger: 20 })],
  );
  await teller.pay(payee, 1n);
  assert.deepEqual(await teller.pay(payee, 1n), { accepted: true, hash: "cc", ledger: 20 });
});

test("a network failure is not a refusal", async () => {
  await assert.rejects(tellerWith([new Error("offline")]).pay(payee, 1n), /offline/);
  await assert.rejects(tellerWith([new CallRefused("transfer", undefined, "host error")]).pay(payee, 1n));
});
