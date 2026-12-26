import assert from "node:assert/strict";
import { test } from "node:test";
import { nativeToScVal, type rpc, xdr } from "@stellar/stellar-sdk";
import { News } from "../src/chain/index.ts";

const about = nativeToScVal("me", { type: "symbol" });
const at = (ledger: number) => `${(BigInt(ledger) << 32n).toString().padStart(19, "0")}-0000000000`;

/** Reads 10,000 ledgers for one request, as the network does. */
class Ledgers {
  latest = 50_000;
  oldest = 1_000;
  asked: (number | string)[] = [];
  down = false;
  events = [9_000, 21_000, 49_999];
  getHealth = async () => ({ oldestLedger: this.oldest });
  getEvents = async (request: rpc.Api.GetEventsRequest) => {
    if (this.down) throw new Error("no network");
    const from = "cursor" in request && request.cursor ? Number(BigInt(request.cursor.split("-")[0]!) >> 32n) + 1 : request.startLedger!;
    this.asked.push(from);
    if (from < this.oldest) throw new Error("startLedger must be within the ledger range");
    const to = Math.min(this.latest, from + 9_999);
    const events = this.events
      .filter((ledger) => ledger >= from && ledger <= to)
      .map((ledger) => ({ id: at(ledger), ledger, txHash: `tx${ledger}`, topic: [nativeToScVal("paid", { type: "symbol" }), about], value: xdr.ScVal.scvVoid() }));
    return { events, cursor: at(to), latestLedger: this.latest } as unknown as rpc.Api.GetEventsResponse;
  };
}
const ledgers = async (news: News) => (await news.read()).map(({ ledger }) => ledger);

test("an old account hears its newest events too", async () => {
  const network = new Ledgers();
  assert.deepEqual(await ledgers(new News(network, ["C"], about, 5_000)), [9_000, 21_000, 49_999]);
  assert.equal(network.asked.length, 5);
});

test("the next look asks only for what is new, and tells nothing twice", async () => {
  const network = new Ledgers();
  const news = new News(network, ["C"], about, 45_000);
  assert.deepEqual(await ledgers(news), [49_999]);
  network.latest = 50_002;
  network.events.push(50_001);
  const [one, two] = await Promise.all([ledgers(news), ledgers(news)]);
  assert.deepEqual([one, two], [[49_999, 50_001], [49_999, 50_001]]);
  assert.deepEqual(network.asked, [45_000, 50_001]);
});

test("an account older than the network's memory starts at what is left", async () => {
  const network = new Ledgers();
  network.oldest = 20_000;
  assert.deepEqual(await ledgers(new News(network, ["C"], about, 5_000)), [21_000, 49_999]);
});

test("without the network it keeps what it heard, but does not say that nothing happened", async () => {
  const network = new Ledgers();
  const news = new News(network, ["C"], about, 45_000);
  network.down = true;
  await assert.rejects(news.read(), /no network/);
  network.down = false;
  await news.read();
  network.down = true;
  assert.deepEqual([await ledgers(news), news.caughtUp], [[49_999], false]);
});

test("a slow first reading keeps nobody waiting", async () => {
  const network = new Ledgers();
  const fast = network.getEvents;
  network.getEvents = async (request) => (await new Promise((resolve) => setTimeout(resolve, 30)), fast(request));
  const news = new News(network, ["C"], about, 5_000);
  const first = await news.soon(45);
  assert.deepEqual([first.map(({ ledger }) => ledger), news.caughtUp], [[9_000], false]);
  assert.deepEqual([await ledgers(news), news.caughtUp], [[9_000, 21_000, 49_999], true]);
});
