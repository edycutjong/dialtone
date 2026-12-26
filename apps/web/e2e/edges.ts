/**
 * What the story does not show, on Stellar testnet in a real browser:
 *
 *   1. a thief who robs an account that has spent nothing yet;
 *   2. a stolen key used somewhere else, which the guardian still has to see;
 *   3. a guardian who turns down the second passkey prompt, and then finishes;
 *   4. a reload while the network does not answer;
 *   5. the thief gets away with it, and the visitor plays it again as the guardian;
 *   6. two windows that arrive at the same time, and may open only one account;
 *   7. a saved account that no page can draw, which must not leave a blank screen;
 *   8. a part of the page that never arrives, which is not the network's ledger failing.
 *
 *   node e2e/edges.ts [url]
 */
import assert from "node:assert/strict";
import { Keypair } from "@stellar/stellar-sdk";
import { Chain, Line } from "@dialtone/core/chain";
import { chromium } from "playwright-core";
import deployment from "../../../deployments/testnet.json" with { type: "json" };

const url = (process.argv[2] ?? "http://localhost:4173").replace(/\/$/, "");
const browser = await chromium.launch({ channel: "chrome" });
const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const page = await context.newPage();
const device = await context.newCDPSession(page);
await device.send("WebAuthn.enable");
const { authenticatorId } = await device.send("WebAuthn.addVirtualAuthenticator", {
  options: { protocol: "ctap2", transport: "internal", hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true },
});
const SLOW = { timeout: 90_000 };
const button = (name: string | RegExp) => page.getByRole("button", { name });
const go = (name: string) => page.getByRole("navigation").getByRole("link", { name }).click();
const record = () => page.evaluate(() => JSON.parse(localStorage.getItem("dialtone.account")!));
const pass = (what: string) => console.log(`PASS  ${what}`);

try {
  await page.goto(`${url}/attack`);
  await button("Try all eight").waitFor(SLOW);

  await button(/Drain it through Mama/).click();
  const slip = page.locator(".pad > li").first();
  await slip.waitFor(SLOW);
  assert.match(await slip.innerText(), /Pay Mama 21 XLM[\s\S]*REFUSED[\s\S]*SpendingLimitExceeded/);
  pass("an account that has spent nothing refuses 21 XLM to Mama");

  await go("Guardian");
  await page.getByText("Nobody is waiting.").waitFor(SLOW);
  const { account, phoneSecret } = await record();
  const contracts = { registry: deployment.contracts.payeeRegistry.id, cooloff: deployment.contracts.payeeCooloff.id, token: deployment.token.id };
  const phone = Keypair.fromSecret(phoneSecret);
  const stranger = Keypair.random().publicKey();
  await new Line(await Chain.open(), contracts, account, [], phone).propose(stranger);
  await page.getByText("Someone is waiting.").waitFor(SLOW);
  await page.getByText(stranger).waitFor();
  await page.getByText("This browser has no name for them.").waitFor();
  pass("a payee asked for from another program shows up here");

  await button("Use my passkey").click();
  while (!(await device.send("WebAuthn.getCredentials", { authenticatorId })).credentials.length) await page.waitForTimeout(100);
  await device.send("WebAuthn.setUserVerified", { authenticatorId, isUserVerified: false });
  await page.getByText("It is on the account now, next to the old key").waitFor(SLOW);
  await page.getByText("One step left").waitFor();
  const between = (await record()).guardian;
  assert.ok(between.secret && between.passkey, "both keys are there");
  await device.send("WebAuthn.setUserVerified", { authenticatorId, isUserVerified: true });
  await button("Finish the switch").click();
  await page.getByText("Your passkey guards this account").waitFor(SLOW);
  assert.equal((await record()).guardian.secret, undefined);
  pass("a passkey prompt turned down half way says so, and can be finished");

  await button("Cancel someone new").click();
  await page.locator(".waiting", { hasText: "You said no" }).waitFor(SLOW);
  pass("the passkey cancels the payee that came from elsewhere");

  await page.route(/soroban-testnet/, (route) => route.abort());
  await page.reload();
  await page.getByText("Stellar testnet did not answer").waitFor(SLOW);
  assert.equal(await page.getByText("Nobody is waiting.").count(), 0, "no calm message without an answer");
  await page.unroute(/soroban-testnet/);
  await page.getByText("How long is the wait?").waitFor(SLOW);
  await page.getByText("Stellar testnet did not answer").waitFor({ ...SLOW, state: "hidden" });
  pass("without the network the page says so, and it recovers by itself");

  await page.getByRole("button", { name: "Throw this account away" }).click();
  await button("Open a test account").click();
  await page.getByText("How long is the wait?").waitFor(SLOW);
  await page.getByText("1 minute").click();
  await page.locator(".feed li", { hasText: "The wait is now 12 ledgers" }).waitFor(SLOW);
  await go("Thief");
  await button(/Add yourself/).click();
  await button("Take what the limit allows").waitFor({ timeout: 150_000 });
  await button("Take what the limit allows").click();
  await page.getByText("You got away with 20 XLM.").waitFor(SLOW);
  await button("Now be the guardian, and stop it").click();
  await button("Cancel the thief").click(SLOW);
  await page.locator(".waiting", { hasText: "You said no" }).waitFor(SLOW);
  await page.getByRole("link", { name: "Be the thief again, and see" }).click();
  await button(/Add yourself/).click();
  await page.locator(".pad > li", { hasText: "PayeeNotActive" }).first().waitFor(SLOW);
  pass("after a theft, the visitor is the guardian of the next one, and stops it");

  const newcomer = await browser.newContext();
  const [one, two] = [await newcomer.newPage(), await newcomer.newPage()];
  await Promise.all([one.goto(`${url}/call`), two.goto(`${url}/attack`)]);
  await one.bringToFront();
  await one.getByRole("button", { name: "Pick up the phone" }).click();
  await two.getByRole("button", { name: "Try all eight" }).waitFor(SLOW);
  const key = await two.locator(".tag__key").innerText();
  assert.equal(await one.evaluate(() => JSON.parse(localStorage.getItem("dialtone.account")!).phoneSecret), key);
  if (await one.getByRole("button", { name: "Pick up the phone" }).isVisible()) await one.getByRole("button", { name: "Pick up the phone" }).click();
  await one.getByLabel("Say it, or type it").fill("Pay Mama one lumen");
  await one.getByRole("button", { name: "Say", exact: true }).click();
  await one.getByText("Enter your PIN to confirm").waitFor();
  for (const digit of "2468") await one.keyboard.press(digit);
  await one.locator(".pad > li", { hasText: "CLEARED" }).waitFor(SLOW);
  pass("two windows at once share one account, and it pays");

  const broken = await (await browser.newContext()).newPage();
  // Saved against today's contracts, so it is not thrown away as out of date.
  await broken.addInitScript((registry) => {
    if (sessionStorage.getItem("spoilt")) return;
    sessionStorage.setItem("spoilt", "yes");
    localStorage.setItem("dialtone.account", JSON.stringify({ version: 1, registry }));
  }, deployment.contracts.payeeRegistry.id);
  await broken.goto(`${url}/call`);
  await broken.getByRole("heading", { name: "Bad line." }).waitFor();
  await broken.getByRole("button", { name: /start again/ }).click();
  await broken.getByRole("button", { name: "Pick up the phone" }).waitFor(SLOW);
  pass("a saved account that cannot be drawn says so, and can be left behind");

  const cut = await (await browser.newContext()).newPage();
  await cut.route(/\/assets\/session-[^/]*\.js$/, (route) => route.abort());
  await cut.goto(`${url}/call`);
  await cut.getByRole("button", { name: "Pick up the phone" }).click();
  await cut.getByText("Part of this page did not load").first().waitFor(SLOW);
  pass("a part of the page that does not arrive is called that");

  const deaf = await (await browser.newContext()).newPage();
  await deaf.route(/\/assets\/watch-[^/]*\.js$/, (route) => route.abort());
  await deaf.goto(`${url}/watch#C${"A2".repeat(27)}B.1`);
  await deaf.getByText("Part of this page did not load").waitFor();
  assert.equal(await deaf.getByText("It keeps trying").count(), 0, "no promise it cannot keep");
  pass("the watching page says at once that it cannot warn, and why");
} catch (error) {
  await page.screenshot({ path: "failed-edges.png", fullPage: true });
  throw error;
} finally {
  await browser.close();
}
