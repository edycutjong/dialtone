/**
 * Plays the whole story in a real browser, on Stellar testnet: the call, the
 * guardian, the passkey and the thief. The passkey is Chrome's own virtual
 * authenticator.
 *
 *   node e2e/story.ts [url]
 *     --width <px>        1440, or 375 for a phone
 *     --record <file>     save what happened as JSON
 *     --shots <folder>    save screenshots
 */
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { chromium, type Locator } from "playwright-core";

const { values: options, positionals } = parseArgs({
  allowPositionals: true,
  options: { width: { type: "string", default: "1440" }, record: { type: "string" }, shots: { type: "string" } },
});
const url = (positionals[0] ?? "http://localhost:4173").replace(/\/$/, "");
const width = Number(options.width);
const started = Date.now();
const seconds = () => Math.round((Date.now() - started) / 100) / 10;

interface Step {
  what: string;
  stamp: string;
  error?: string;
  tx: string;
  at: number;
}
const steps: Step[] = [];
const complaints: string[] = [];

const browser = await chromium.launch({ channel: "chrome" });
const context = await browser.newContext({
  viewport: { width, height: width < 600 ? 812 : 720 },
  ...(width < 600 && { isMobile: true, hasTouch: true, deviceScaleFactor: 2 }),
});
const page = await context.newPage();
page.on("console", (message) => {
  if (["error", "warning"].includes(message.type())) complaints.push(`${message.type()}: ${message.text()}`);
});
page.on("pageerror", (error) => complaints.push(`exception: ${error.message}`));

const authenticator = await context.newCDPSession(page);
await authenticator.send("WebAuthn.enable");
await authenticator.send("WebAuthn.addVirtualAuthenticator", {
  options: {
    protocol: "ctap2",
    transport: "internal",
    hasResidentKey: true,
    hasUserVerification: true,
    isUserVerified: true,
    automaticPresenceSimulation: true,
  },
});

let shots = 0;
async function shoot(name: string) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  assert.ok(overflow <= 0, `${name} is ${overflow} px too wide`);
  if (!options.shots) return;
  mkdirSync(options.shots, { recursive: true });
  await page.waitForTimeout(700);
  await page.screenshot({ path: `${options.shots}/${width}-${++shots}-${name}.png`, fullPage: true });
}
const go = (name: string) => page.getByRole("navigation").getByRole("link", { name }).click();
const button = (name: string | RegExp) => page.getByRole("button", { name });
const SLOW = { timeout: 60_000 };

/** Waits for a new slip on top of the pad, and checks its stamp. */
async function slip(what: string, stamp: string, error?: string, work?: () => Promise<unknown>) {
  const top = page.locator(".pad > li").first();
  const before = await page.locator(".pad > li").count();
  await work?.();
  await page.waitForFunction((count) => document.querySelectorAll(".pad > li").length > count, before, SLOW);
  assert.equal(await top.locator(".stamp").innerText(), stamp, what);
  if (error) assert.match(await top.locator(".slip__error").innerText(), new RegExp(error), what);
  // The first link is the ledger's. A refusal that landed also offers the reason.
  const tx = (await top.locator(".slip__foot a").first().getAttribute("href"))!.split("/").pop()!;
  if (stamp === "REFUSED") {
    const why = await top.getByRole("link", { name: "Why it failed, in Stellar Lab" }).getAttribute("href");
    assert.ok(why!.includes(tx), `${what}: the reason link is for another transaction`);
  }
  steps.push({ what, stamp, ...(error && { error }), tx, at: seconds() });
  console.log(`${String(seconds()).padStart(6)} s  ${stamp.padEnd(9)} ${what} ${error ?? ""} ${tx.slice(0, 8)}`);
}
/** Waits for the guardian's decision to reach the feed, which is read from the ledger. */
async function decided(what: string, text: RegExp, work: () => Promise<unknown>) {
  await work();
  const entry = page.locator(".feed li").filter({ hasText: text }).first();
  await entry.waitFor(SLOW);
  const tx = (await entry.locator("a").getAttribute("href"))!.split("/").pop()!;
  steps.push({ what, stamp: "DONE", tx, at: seconds() });
  console.log(`${String(seconds()).padStart(6)} s  DONE      ${what} ${tx.slice(0, 8)}`);
}
async function inView(what: Locator, name: string) {
  const [bottom, height] = await what.evaluate((one) => [one.getBoundingClientRect().bottom, innerHeight]);
  assert.ok(bottom! <= height!, `${name} ends at ${bottom} px, in a window of ${height}`);
}
async function type(sentence: string) {
  await page.getByLabel("Say it, or type it").fill(sentence);
  await page.getByRole("button", { name: "Say", exact: true }).click();
}
async function pin() {
  await page.getByText("Enter your PIN to confirm").waitFor();
  for (const key of "2468") await page.locator(".key", { has: page.locator(`b:text-is("${key}")`) }).click();
}

try {
  // Home
  await page.goto(url);
  await page.getByText("has just asked Stellar").waitFor(SLOW);
  await shoot("home");
  await page.getByRole("link", { name: "Pick up the phone" }).first().click();

  // The call. The account opens in the meantime, and only the payment waits for it.
  const arrived = seconds();
  await button("Pick up the phone").click();
  await page.getByText("Hello. Who would you like to pay?").waitFor({ timeout: 5_000 });
  await shoot("opening");
  await type("Send five lumens to Mama");
  await page.getByText("Five lumens, to Mama. Enter your PIN to confirm.").waitFor(SLOW);
  await inView(page.getByText("Your PIN is"), "the PIN");
  await shoot("read-back");
  await slip("Pay Mama 5 XLM", "CLEARED", undefined, pin);
  const firstPaymentIn = Math.round(seconds() - arrived);
  console.log(`${firstPaymentIn} s  from opening the page to the first payment, account included`);
  if (width > 600) await inView(page.locator(".ideas .is-next"), "what to say next");
  await shoot("paid");
  await type("Add Kevin");
  await button("Key it in for me").click();
  await slip("Ask for Kevin", "HOLDING", undefined, pin);
  await type("Pay Kevin one lumen");
  await slip("Pay Kevin 1 XLM during the hold", "REFUSED", "PayeeStillHolding 4150", pin);
  await shoot("refused");

  // The guardian
  await go("Guardian");
  await page.getByText("Someone is waiting.").waitFor(SLOW);
  await shoot("guardian");
  await button("Use my passkey").click();
  await page.getByText("Your passkey guards this account").waitFor(SLOW);
  console.log(`${seconds()} s  the passkey owns the account`);
  const stored = await page.evaluate(() => JSON.parse(localStorage.getItem("dialtone.account")!));
  assert.equal(stored.guardian.secret, undefined, "no guardian key is left in the browser");
  const handOver = stored.slips.filter((one: { by: string }) => one.by === "guardian").reverse();
  for (const { title, hash } of handOver) steps.push({ what: title, stamp: "DONE", tx: hash, at: seconds() });
  await decided("The passkey cancels Kevin", /guardian cancelled Kevin/, () => button("Cancel Kevin").click());
  await page.getByRole("link", { name: "Try to pay Kevin from the phone" }).waitFor();
  await decided("The passkey turns approval mode on", /now wait for the guardian/, () => page.getByText("Wait for my OK").click());
  await shoot("passkey");

  // A reload finds the same account, and the phone knows what the guardian did
  await go("Phone");
  await page.reload();
  await button("Pick up the phone").click();
  await type("Pay Kevin one lumen");
  await slip("Pay Kevin 1 XLM after the guardian cancelled him", "REFUSED", "PayeeNotActive 4152", pin);
  await type("Add Eve");
  await button("Key it in for me").click();
  await slip("Ask for Eve", "HOLDING", undefined, pin);
  await type("Pay Eve one lumen");
  await slip("Pay Eve 1 XLM without the guardian's yes", "REFUSED", "PayeeAwaitingApproval 4151", pin);
  await go("Guardian");
  await decided("The passkey lets Eve in", /guardian let Eve in/, () => button("I know them, let them in").click());
  await go("Phone");
  await type("Pay Eve one lumen");
  await slip("Pay Eve 1 XLM after the guardian's yes", "CLEARED", undefined, pin);

  // The thief
  await go("Guardian");
  await decided("The passkey turns approval mode off", /now clear after the hold/, () => page.getByText("Let them in after a wait").click());
  await go("Thief");
  await shoot("thief");
  await button("Try all eight").click();
  await button("Stop after this one").waitFor();
  await button("Try all eight").waitFor({ timeout: 180_000 });
  const tries = await page.evaluate(() => JSON.parse(localStorage.getItem("dialtone.account")!).slips.filter((one: { by: string }) => one.by === "thief").reverse());
  for (const { title, stamp, error, code, hash } of tries) {
    steps.push({ what: `Thief: ${title}`, stamp, ...(error && { error: `${error} ${code}` }), tx: hash, at: seconds() });
    console.log(`          ${stamp.padEnd(9)} ${title} ${error ?? ""} ${hash?.slice(0, 8)}`);
  }
  assert.equal(tries.filter((one: { stamp: string }) => one.stamp === "REFUSED").length, 8, "all eight are refused");
  assert.ok(tries.every((one: { hash?: string }) => one.hash), "each has a transaction");
  assert.equal((await page.locator(".score__sum").innerText()).replace(/\s+/g, " "), "0 XLM");
  await shoot("robbed");
  await page.getByText("Nobody stopped you.").waitFor({ timeout: 180_000 });
  await slip("Thief: take what the limit allows, after the hold", "CLEARED", undefined, () => button("Take what the limit allows").click());
  await page.waitForFunction(() => document.querySelector(".score__sum")?.textContent?.startsWith("14"), undefined, SLOW);
  await slip("Thief: one more", "REFUSED", "SpendingLimitExceeded 3221", () => button("Try one more").click());
  await shoot("limit");

  assert.deepEqual(complaints, [], "nothing in the console");
  console.log(`\nPASS at ${width} px in ${seconds()} s: ${steps.length} transactions, and nothing in the console`);
  if (options.record) {
    const { account } = stored;
    const record = { ranAt: new Date(started).toISOString(), url, width, firstPaymentInSeconds: firstPaymentIn, seconds: seconds(), account, console: complaints, steps };
    writeFileSync(options.record, `${JSON.stringify(record, null, 2)}\n`);
  }
} catch (error) {
  await page.screenshot({ path: `${options.shots ?? "."}/failed-${width}.png`, fullPage: true });
  console.log("console:", complaints);
  throw error;
} finally {
  await browser.close();
}
