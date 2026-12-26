/**
 * The guardian's other device, on Stellar testnet: two browsers that share
 * nothing but the link. The first one opens the account and has its keys. The
 * second one has to notice a new payee by itself.
 *
 * Then a copy of the passkey goes to the second browser, the way a password
 * manager would sync it, and that browser cancels. Both passkeys are Chrome's
 * virtual authenticators: this does not show that a real phone syncs one.
 *
 *   node e2e/watch.ts [url]
 *     --record <file>     save what happened as JSON
 *     --shots <folder>    save screenshots
 */
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { type BrowserContextOptions, chromium } from "playwright-core";

const { values: options, positionals } = parseArgs({
  allowPositionals: true,
  options: { record: { type: "string" }, shots: { type: "string" } },
});
const url = (positionals[0] ?? "http://localhost:4173").replace(/\/$/, "");
if (options.shots) mkdirSync(options.shots, { recursive: true });
const browser = await chromium.launch({ channel: "chrome" });
const complaints: string[] = [];
const started = Date.now();
const steps: { what: string; tx?: string; seconds?: number }[] = [];
const done = (step: (typeof steps)[number]) => {
  steps.push(step);
  console.log(`PASS  ${step.what}${step.seconds === undefined ? "" : `, ${step.seconds} s`}`);
};
const SLOW = { timeout: 90_000 };
const VIRTUAL = { protocol: "ctap2", transport: "internal", hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true } as const;

async function device(name: string, settings: BrowserContextOptions) {
  const context = await browser.newContext(settings);
  const page = await context.newPage();
  page.on("console", (message) => ["error", "warning"].includes(message.type()) && complaints.push(`${name}: ${message.text()}`));
  page.on("pageerror", (error) => complaints.push(`${name}: ${error.message}`));
  const keys = await context.newCDPSession(page);
  await keys.send("WebAuthn.enable");
  const { authenticatorId } = await keys.send("WebAuthn.addVirtualAuthenticator", { options: VIRTUAL });
  const shoot = async (what: string) => {
    if (!options.shots) return;
    await page.waitForTimeout(900);
    await page.screenshot({ path: `${options.shots}/${name}-${what}.png`, fullPage: true });
  };
  return { context, page, keys, authenticatorId, shoot, button: (label: string | RegExp) => page.getByRole("button", { name: label }) };
}

const home = await device("first", { viewport: { width: 1440, height: 900 } });
const phone = await device("second", { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
await phone.context.grantPermissions(["notifications"], { origin: url });

const go = (name: string) => home.page.getByRole("navigation").getByRole("link", { name }).click();
async function ask(name: string) {
  await go("Phone");
  if (await home.button("Pick up the phone").isVisible()) await home.button("Pick up the phone").click();
  await home.page.getByLabel("Say it, or type it").fill(`Add ${name}`);
  await home.button("Say").last().click();
  await home.button("Key it in for me").click();
  await home.page.getByText("Enter your PIN to confirm").waitFor();
  for (const key of "2468") await home.page.locator(".key", { has: home.page.locator(`b:text-is("${key}")`) }).click();
  await home.page.locator(".pad > li", { hasText: name }).first().waitFor(SLOW);
  return Date.now();
}
const shown = () => phone.page.evaluate(async () => {
  const worker = await navigator.serviceWorker.getRegistration("/watch");
  return ((await worker?.getNotifications()) ?? []).map(({ title }) => title);
});
const lastSlip = () => home.page.evaluate(() => JSON.parse(localStorage.getItem("dialtone.account")!).slips[0].hash as string);
const overflow = () => phone.page.evaluate(() => document.documentElement.scrollWidth - innerWidth);

try {
  await home.page.goto(`${url}/call`);
  await home.page.waitForFunction(() => localStorage.getItem("dialtone.account"), undefined, SLOW);
  await go("Guardian");
  const link = (await home.page.getByRole("link", { name: "Open it in a new tab" }).getAttribute("href"))!;
  const { account, ...secrets } = await home.page.evaluate(() => JSON.parse(localStorage.getItem("dialtone.account")!));
  assert.ok(link.includes(account));
  for (const secret of [secrets.phoneSecret, secrets.guardian.secret]) assert.ok(!link.includes(secret), "no key in the link");
  await home.page.locator(".second__code svg").waitFor();
  await home.shoot("guardian");

  await phone.page.goto(link);
  await phone.page.getByText("All quiet.").waitFor(SLOW);
  await phone.shoot("quiet");
  await phone.button("Let it ring").click();
  await phone.page.getByText("It will ring").waitFor();
  assert.equal(await phone.page.evaluate(() => localStorage.length), 0, "the second device stores nothing");
  done({ what: "a second browser follows the account with nothing but the link" });

  const askedAt = await ask("Kevin");
  const kevin = await lastSlip();
  await phone.page.getByText("Someone new is asking to be paid.").waitFor(SLOW);
  const seconds = Math.round((Date.now() - askedAt) / 100) / 10;
  await phone.button("Silence the bell").waitFor();
  await phone.page.locator(".is-ringing", { hasText: "left to say no" }).waitFor();
  await phone.page.waitForTimeout(500);
  assert.deepEqual(await shown(), ["Someone new is asking to be paid"]);
  assert.ok((await overflow()) <= 0, "too wide");
  done({ what: "it rings and shows a notification when the phone asks for Kevin", tx: kevin, seconds });
  await phone.page.getByText("this device can only look").waitFor();
  assert.equal(await phone.button(/Cancel/).count(), 0);
  await phone.shoot("ringing");
  await phone.page.setViewportSize({ width: 1280, height: 800 });
  assert.ok((await overflow()) <= 0, "too wide on a computer");
  await phone.shoot("ringing-wide");
  await phone.page.setViewportSize({ width: 390, height: 844 });
  await phone.button("Silence the bell").click();
  done({ what: "without a passkey on the account it can only look" });

  await go("Guardian");
  await home.button("Use my passkey").click();
  await home.page.getByText("Your passkey guards this account").waitFor(SLOW);
  await phone.button("Cancel, with your passkey").click(SLOW);
  await phone.page.getByText("This device did not use the passkey").waitFor(SLOW);
  done({ what: "a device without the passkey cannot cancel" });

  const { credentials } = await home.keys.send("WebAuthn.getCredentials", { authenticatorId: home.authenticatorId });
  assert.equal(credentials.length, 1);
  await phone.keys.send("WebAuthn.addCredential", { authenticatorId: phone.authenticatorId, credential: credentials[0]! });
  await phone.button("Cancel, with your passkey").click();
  const verdict = phone.page.locator(".waiting", { hasText: "You said no, from this device" });
  await verdict.waitFor(SLOW);
  const cancelled = (await verdict.getByRole("link").getAttribute("href"))!.split("/").pop()!;
  await phone.shoot("cancelled");
  await home.page.locator(".waiting", { hasText: "You said no" }).waitFor(SLOW);
  done({ what: "with a copy of the passkey it cancels Kevin, and the first browser sees it", tx: cancelled });

  await ask("Eve");
  await go("Thief");
  await home.button(/Add yourself/).click();
  await home.page.locator(".pad > li", { hasText: "PayeeStillHolding" }).first().waitFor(SLOW);
  await phone.page.getByText("2 new people are asking to be paid.").waitFor(SLOW);
  await go("Guardian");
  await home.shoot("two-waiting");
  await home.button("Cancel all 2").click();
  await home.page.locator(".feed li", { hasText: "cancelled everyone who was waiting: 2" }).waitFor(SLOW);
  const all = await lastSlip();
  await phone.page.getByText("All quiet.").waitFor(SLOW);
  await phone.page.locator(".feed li", { hasText: "cancelled everyone who was waiting: 2" }).waitFor(SLOW);
  done({ what: "one signature cancels everybody who waits", tx: all });

  await phone.context.setOffline(true);
  await phone.page.getByText("this page cannot warn you").waitFor({ timeout: 60_000 });
  await phone.page.getByText("It cannot warn you right now").waitFor();
  assert.equal(await phone.page.getByText("It will ring").count(), 0, "no promise that it cannot keep");
  await phone.shoot("blind");
  await phone.context.setOffline(false);
  await phone.page.getByText("this page cannot warn you").waitFor({ ...SLOW, state: "hidden" });
  done({ what: "without the network it says that it cannot warn, and recovers" });

  const deaf = await phone.context.newPage();
  await deaf.route(/stellar\.org/, (route) => route.abort());
  await deaf.goto(link);
  await deaf.getByText("It cannot warn you right now").waitFor({ timeout: 60_000 });
  await deaf.getByText("this page cannot warn you").waitFor();
  assert.equal(await deaf.getByText("It will ring").count(), 0);
  await deaf.close();
  done({ what: "if the network never answers, it says so too" });

  const unexpected = complaints.filter((text) => !/Could not read the ledger|ERR_INTERNET_DISCONNECTED|NotAllowedError/.test(text));
  assert.deepEqual(unexpected, [], "nothing else in the console");
  if (options.record) {
    const record = { ranAt: new Date(started).toISOString(), url, passkeys: "Chrome's virtual authenticators, the second a copy of the first", account, steps };
    writeFileSync(options.record, `${JSON.stringify(record, null, 2)}\n`);
  }
} catch (error) {
  await home.page.screenshot({ path: `${options.shots ?? "."}/failed-first.png`, fullPage: true });
  await phone.page.screenshot({ path: `${options.shots ?? "."}/failed-second.png`, fullPage: true });
  console.log("console:", complaints);
  throw error;
} finally {
  await browser.close();
}
