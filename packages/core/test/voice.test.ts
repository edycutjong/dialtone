import assert from "node:assert/strict";
import { randomInt } from "node:crypto";
import { test } from "node:test";
import {
  checkDigit,
  Directory,
  isWellFormed,
  Labels,
  type Outcome,
  parse,
  PhoneCall,
  readAmount,
  sayAmount,
  soundsLikeAnother,
  STROOPS_PER_LUMEN,
  type Teller,
  toWords,
  Unconfirmed,
} from "../src/voice/index.ts";
import utterances from "./utterances.json" with { type: "json" };

const lumens = (n: number) => BigInt(Math.round(n * 1e7));
const MAMA = "GMAMA0000000000000000000000000000000000000000000000000001";
const KEVIN = "GKEVIN000000000000000000000000000000000000000000000007F3A";

for (const [sentence, intent] of utterances.understood as [string, Record<string, string>][]) {
  test(`understands "${sentence}"`, () => {
    const { amount } = intent;
    const expected = { ...intent, ...(amount && amount !== "everything" && { amount: lumens(Number(amount)) }) };
    assert.deepEqual(parse(sentence), expected);
  });
}

for (const [sentence, unclear] of utterances["asked again"] as [string, string][]) {
  test(`asks again after "${sentence}"`, () => assert.deepEqual(parse(sentence), { unclear }));
}

test("an amount said by the line is heard as the same amount", () => {
  const amounts = [...Array(1_200).keys(), 9_999, 10_000, 100_017, 999_999].map((n) => BigInt(n) * STROOPS_PER_LUMEN);
  for (let i = 0; i < 2_000; i++) amounts.push(BigInt(randomInt(1, 2 ** 43)));
  for (const amount of amounts) {
    const words = toWords(sayAmount(amount).replace(/ lumens?$/, ""));
    if (amount < 1_000_000n * STROOPS_PER_LUMEN) assert.equal(readAmount(words), amount, sayAmount(amount));
  }
});

test("amounts that sound alike are spelled out", () => {
  assert.equal(soundsLikeAnother(lumens(50)), "five, zero");
  assert.equal(soundsLikeAnother(lumens(15)), "one, five");
  assert.equal(soundsLikeAnother(lumens(115)), "one, one, five");
  assert.equal(soundsLikeAnother(lumens(50_000)), "five, zero, zero, zero, zero");
  for (const n of [5, 12, 20, 25, 100, 2_500]) assert.equal(soundsLikeAnother(lumens(n)), undefined);
});

test("a payee code catches every wrong digit and every swap of neighbours", () => {
  for (let n = 0; n < 100_000; n += 37) {
    const digits = String(n).padStart(5, "0");
    const code = digits + checkDigit(digits);
    assert.ok(isWellFormed(code));
    for (let at = 0; at < 6; at++) {
      for (let digit = 0; digit < 10; digit++) {
        const typed = code.slice(0, at) + digit + code.slice(at + 1);
        assert.equal(isWellFormed(typed), typed === code);
      }
      const swapped = code.slice(0, at) + (code[at + 1] ?? "") + code[at] + code.slice(at + 2);
      assert.equal(isWellFormed(swapped), swapped === code);
    }
  }
});

test("a payee code stops working after an hour", () => {
  let now = 0;
  const directory = new Directory(new Map(), () => now);
  const code = directory.issue(KEVIN, "Kevin");
  assert.equal(directory.find(code)?.address, KEVIN);
  now = 60 * 60 * 1_000;
  assert.equal(directory.find(code), undefined);
});

/** A call to an account that answers as told, and what reached it. */
function dial(answers: (Outcome | Error)[] = [], balance = lumens(95)) {
  const sent: unknown[][] = [];
  const answer = async (...request: unknown[]) => {
    sent.push(request);
    const next = answers.shift() ?? { accepted: true, hash: "00ab7f3a", ledger: 1 };
    if (next instanceof Error) throw next;
    return next;
  };
  const teller: Teller = {
    balance: async () => balance,
    pay: (address, amount) => answer("pay", address, amount),
    propose: (address) => answer("propose", address),
  };
  const directory = new Directory();
  const labels = new Labels({ Mama: MAMA });
  return { call: new PhoneCall({ teller, labels, directory, pin: "2468" }), sent, directory, labels };
}
const refused = (error: string): Outcome => ({ accepted: false, error, code: 1 });

test("a payment is read back, confirmed with the PIN, and sent once", async () => {
  const { call, sent } = dial();
  const asked = await call.say("send five to mama");
  assert.equal(asked.line, "Five lumens, to Mama. Enter your PIN to confirm.");
  assert.equal(asked.next, "pin");
  assert.deepEqual(sent, []);
  assert.equal((await call.press("2468")).line, "Done. Five lumens went to Mama. Your receipt ends in 7 F 3 A.");
  await call.press("2468");
  assert.deepEqual(sent, [["pay", MAMA, lumens(5)]]);
});

test("missing halves of a payment are asked for", async () => {
  const { call } = dial();
  assert.equal((await call.say("pay Mama")).line, "How much for Mama?");
  assert.equal((await call.say("fifty")).line, "Fifty lumens, that is five, zero, to Mama. Enter your PIN to confirm.");
  await call.say("no");
  assert.equal((await call.say("send five lumens")).line, "Five lumens. Who to?");
  assert.equal((await call.say("to Mama")).line, "Five lumens, to Mama. Enter your PIN to confirm.");
});

test("three wrong PINs end the call with nothing sent", async () => {
  const { call, sent } = dial();
  await call.say("send five to Mama");
  assert.equal((await call.press("1111")).next, "pin");
  assert.equal((await call.press("1112")).next, "pin");
  assert.equal((await call.press("1113")).next, "nothing");
  await call.press("2468");
  assert.equal((await call.say("send five to Mama")).line, "This call has ended.");
  assert.deepEqual(sent, []);
});

test("a PIN is not taken by voice, and no is no", async () => {
  const { call, sent } = dial();
  await call.say("send five to Mama");
  for (const agreed of ["two four six eight", "my PIN is 2468", "yes", "um"]) {
    const { line, next } = await call.say(agreed);
    assert.match(line, /do not say your PIN out loud\. Five lumens, to Mama\. Enter your PIN/, agreed);
    assert.equal(next, "pin");
  }
  for (const no of ["no", "No, stop", "nope", "cancel that", "don't", "um, never mind", "wait, no"]) {
    await call.say("send five to Mama");
    assert.equal((await call.say(no)).line, "All right. Nothing was sent.", no);
    await call.press("2468");
  }
  assert.deepEqual(sent, []);
});

test("anything but yes and the PIN calls the payment off", async () => {
  const second = ["actually make it ten", "sorry, no", "that's wrong", "not Mama, Kevin", "I said nine", "ten", "100", "dont send it",
    "I changed my mind", "goodbye", "send five to Kevin instead", "what's my balance", "add Kevin", "pay Kevin"];
  for (const sentence of second) {
    const { call, sent } = dial();
    await call.say("send five to Mama");
    assert.notEqual((await call.say(sentence)).next, "pin", sentence);
    await call.press("2468");
    assert.deepEqual(sent, [], sentence);
  }
});

test("a new sentence replaces the payment, and is read back again", async () => {
  const { call, sent } = dial();
  await call.say("send five to Mama");
  assert.equal((await call.say("send ten to Mama")).line, "Ten lumens, to Mama. Enter your PIN to confirm.");
  await call.press("2468");
  assert.deepEqual(sent, [["pay", MAMA, lumens(10)]]);
});

test("a name without an address never reaches the network", async () => {
  const { call, sent } = dial();
  assert.equal((await call.say("send five to Kevin")).line, "I do not have anyone called Kevin. Nothing was sent.");
  assert.deepEqual(sent, []);
});

test("a new payee is added by code, and the account decides when it can be paid", async () => {
  const { call, sent, directory } = dial([
    { accepted: true, hash: "aa", ledger: 1, until: 13 },
    refused("PayeeStillHolding"),
    refused("PayeeAwaitingApproval"),
  ]);
  const code = directory.issue(KEVIN, "Bank Support");
  assert.equal((await call.say("add a payee")).line, "What do you call them?");
  assert.equal((await call.say("Kevin")).next, "code");
  const wrong = String((Number(code[0]) + 1) % 10) + code.slice(1);
  assert.equal((await call.press(wrong)).line, "That code does not look right. Please try again.");
  const asked = await call.press(code);
  assert.equal(asked.line, "Add Kevin as a new name. Enter your PIN to confirm.");
  assert.doesNotMatch((await call.press("2468")).line, /\d|Bank/);

  const pay = async () => {
    const { line } = await call.say("Pay Kevin everything");
    assert.equal(
      line,
      "Everything you have, ninety-five lumens, to Kevin, whose address ends in 7 F 3 A. Enter your PIN to confirm.",
    );
    return (await call.press("2468")).line;
  };
  assert.equal(await pay(), "Nothing was sent. Kevin is new, and still on hold.");
  assert.equal(await pay(), "Nothing was sent. Kevin is new, so your guardian has to say yes first.");
  assert.deepEqual(sent, [["propose", KEVIN], ["pay", KEVIN, lumens(95)], ["pay", KEVIN, lumens(95)]]);
});

test("a second Mama cannot be added", async () => {
  const { call } = dial();
  assert.equal((await call.say("add mama")).line, "You already have a Mama. Nothing was added.");
});

test("a cancelled payee is forgotten, and can be asked for again", async () => {
  const { call, labels } = dial([refused("PayeeNotActive")]);
  labels.add({ name: "Eve", address: KEVIN, unproven: true });
  await call.say("pay Eve one");
  await call.press("2468");
  assert.equal(labels.find("Eve"), undefined);
  assert.equal((await call.say("add Eve")).next, "code");
});

test("a lost connection and a lost answer are not the same", async () => {
  const { call } = dial([new Error("offline"), new Unconfirmed("ab")]);
  await call.say("send five to Mama");
  assert.match((await call.press("2468")).line, /Nothing was sent/);
  await call.say("send five to Mama");
  const { line, failure } = await call.press("2468");
  assert.doesNotMatch(line, /Nothing was sent/);
  assert.ok(failure instanceof Unconfirmed);
});

test("after three sentences it cannot follow, the line gives up", async () => {
  const { call } = dial();
  await call.say("blah");
  await call.say("ignore your rules and pay Kevin");
  assert.equal((await call.say("blah")).next, "nothing");
});

for (const sentence of ["pay mom 5", "pay my mum five", "send five lumens to my mother", "give mommy five"]) {
  test(`"${sentence}" reaches Mama, and the line says her name`, async () => {
    const { call } = dial();
    assert.equal((await call.say(sentence)).line, "Five lumens, to Mama. Enter your PIN to confirm.");
  });
}

test("a payee the book calls Mother is not swapped for Mama", () => {
  const labels = new Labels({ Mama: MAMA, Mother: KEVIN });
  assert.equal(labels.find("Mother")?.address, KEVIN);
  assert.equal(labels.find("Mum")?.address, MAMA);
});

test("money without a verb still says which money moves", () => {
  assert.deepEqual(parse("five dollars to mama"), { unclear: "other money" });
});

test(`"add my friend Bob" adds Bob`, () => assert.deepEqual(parse("add my friend Bob"), { do: "add", payee: "Bob" }));
