import assert from "node:assert/strict";
import { mock, test } from "node:test";
import { Account, type rpc } from "@stellar/stellar-sdk";
import { Chain } from "../src/chain/index.ts";
import { Unconfirmed } from "../src/voice/index.ts";

type Answers = Partial<Record<keyof rpc.Server, unknown[]>>;
const someone = "GAS6CS4YZ7TZ5CL6YURDXTIB5YEKDLHWLICLO6LTMXKTTZVRYT77IAJS";

/** Creates an account against a network that gives these answers, the last one for ever. */
async function send(answers: Answers) {
  const asked: string[] = [];
  const network = new Proxy({} as rpc.Server, {
    get: (_, method: string) => async () => {
      asked.push(method);
      const left: unknown[] = answers[method as keyof rpc.Server] ?? defaults[method]!;
      const answer = left.length > 1 ? left.shift() : left[0];
      if (answer instanceof Error || (answer as { code?: number }).code) throw answer;
      return answer;
    },
  });
  const defaults: Record<string, unknown[]> = {
    getLedgerEntries: [{ entries: [{}] }],
    getAccount: [new Account(someone, "1")],
  };
  const chain = await Chain.open(undefined, network);

  // Every wait passes at once.
  mock.timers.enable({ apis: ["setTimeout"] });
  let settled = false;
  const sending = chain.createAccounts([someone]).finally(() => (settled = true));
  sending.catch(() => {});
  while (!settled) {
    await new Promise((resolve) => setImmediate(resolve));
    mock.timers.tick(10_000);
  }
  mock.timers.reset();
  return { result: sending, count: (method: string) => asked.filter((one) => one === method).length };
}

const lost = Object.assign(new Error("read ECONNRESET"), { code: "ECONNRESET" });
const badSequence = { status: "ERROR", errorResult: { result: { type: "txBadSeq" } } };

test("a transaction the network does not take was not sent", async () => {
  const { result, count } = await send({ sendTransaction: [badSequence] });
  await assert.rejects(result, /did not take .*txBadSeq/);
  assert.equal(count("getTransaction"), 0);
});

test("if the reply is lost, the ledger decides, not the next answer", async () => {
  const landed = await send({ sendTransaction: [lost, badSequence], getTransaction: [{ status: "SUCCESS" }] });
  await landed.result;

  const unknown = await send({ sendTransaction: [lost, badSequence], getTransaction: [{ status: "NOT_FOUND" }] });
  await assert.rejects(unknown.result, Unconfirmed);
});

test("a network that stays silent after sending leaves the result unknown", async () => {
  for (const answers of [
    { sendTransaction: [lost] },
    { sendTransaction: [{ status: "PENDING" }], getTransaction: [lost] },
    { sendTransaction: [{ status: "PENDING" }], getTransaction: [{ status: "NOT_FOUND" }] },
  ]) {
    await assert.rejects((await send(answers)).result, Unconfirmed);
  }
});

test("a busy network is asked again, a wrong question is not", async () => {
  const busy = await send({
    getAccount: [{ code: -32_603, message: "busy" }, new Account(someone, "1")],
    sendTransaction: [{ status: "TRY_AGAIN_LATER" }, { status: "PENDING" }],
    getTransaction: [{ status: "SUCCESS" }],
  });
  await busy.result;
  assert.equal(busy.count("getAccount"), 2);

  const wrong = await send({ getAccount: [{ code: -32_602, message: "invalid params" }] });
  await assert.rejects(wrong.result, /-32602: invalid params/);
  assert.equal(wrong.count("getAccount"), 1);
});

