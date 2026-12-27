/**
 * What a guardian must not lose, on Stellar testnet in a real browser:
 *
 *   1. a payee whose hold ended while the page was closed, when the network is slow with its events;
 *   2. the same, when the network gives no events at all: then the page has to say that its list may be short;
 *   3. the account itself, when the connection drops while a passkey takes over.
 *
 *   node e2e/lost.ts [url]
 */
import assert from "node:assert/strict";
import { Keypair } from "@stellar/stellar-sdk";
import { Chain, Line } from "@dialtone/core/chain";
import { chromium, type Route } from "playwright-core";
import deployment from "../../../deployments/testnet.json" with { type: "json" };

const url = (process.argv[2] ?? "http://localhost:4173").replace(/\/$/, "");
const browser = await chromium.launch({ channel: "chrome" });
const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const page = await context.newPage();
const device = await context.newCDPSession(page);
await device.send("WebAuthn.enable");
await device.send("WebAuthn.addVirtualAuthenticator", {
  options: { protocol: "ctap2", transport: "internal", hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true },
});
const SLOW = { timeout: 90_000 };
const RPC = /soroban-testnet/;
const failures: string[] = [];
const pass = (what: string) => console.log(`PASS  ${what}`);
const check = async (what: string, work: () => Promise<unknown>) => {
  try {
    await work();
    pass(what);
  } catch (error) {
    failures.push(what);
    console.log(`FAIL  ${what}\n      ${(error as Error).message.split("\n")[0]}`);
  }
};
const record = () => page.evaluate(() => JSON.parse(localStorage.getItem("dialtone.account")!));
const method = (route: Route) => (route.request().postDataJSON() as { method?: string } | null)?.method;

try {
  await page.goto(`${url}/guardian`);
  await page.getByRole("button", { name: "Open a test account" }).click();
  await page.getByText("How long is the wait?").waitFor(SLOW);
  const { account, phoneSecret } = await record();
  const contracts = { registry: deployment.contracts.payeeRegistry.id, cooloff: deployment.contracts.payeeCooloff.id, token: deployment.token.id };

  // The guardian is away, and somebody uses the phone's key from another program.
  await page.goto("about:blank");
  const chain = await Chain.open();
  const thief = new Line(chain, contracts, account, [], Keypair.fromSecret(phoneSecret));
  const stranger = Keypair.random().publicKey();
  await thief.propose(stranger);
  while ((await thief.status(stranger)).state !== "Active") await new Promise((resolve) => setTimeout(resolve, 3_000));
  const link = page.locator(`.rows a[href$="${stranger}"]`);

  await page.route(RPC, (route) => (method(route) === "getEvents" ? route.abort() : route.continue()));
  await page.goto(`${url}/guardian`);
  await page.getByText("How long is the wait?").waitFor(SLOW);
  await check("without the network's events, the page says that somebody may be missing", () => page.getByText("somebody may be missing").waitFor({ timeout: 40_000 }));
  await page.unroute(RPC);

  await page.goto("about:blank");
  await page.route(RPC, async (route) => {
    if (method(route) === "getEvents") await new Promise((resolve) => setTimeout(resolve, 4_000));
    await route.continue().catch(() => {});
  });
  await page.goto(`${url}/guardian`);
  await page.getByText("How long is the wait?").waitFor(SLOW);
  await check("a payee let in while the guardian was away is on the list, also on a slow network", () => link.waitFor({ timeout: 40_000 }));
  await page.unroute(RPC);

  for (const step of ["add the passkey", "remove the old key"] as const) {
    let sent = 0;
    // The transaction goes out, and then the line is dead.
    await page.route(RPC, async (route) => {
      if (sent > 0) return route.abort();
      const last = method(route) === "sendTransaction";
      if (!last) return route.continue();
      const reply = await route.fetch();
      sent++;
      return route.fulfill({ response: reply });
    });
    await page.getByRole("button", { name: /Use my passkey|Finish the switch/ }).click();
    await page.getByText("did not say what became of it").waitFor(SLOW).catch(() => {});
    assert.equal(sent, 1, `${step} went out`);
    await page.unroute(RPC);
    await page.reload();
    await page.getByText("How long is the wait?").waitFor(SLOW);
    await check(`the line drops at "${step}", and the guardian can still go on`, async () => {
      if (step === "add the passkey") await page.getByRole("button", { name: "Finish the switch" }).waitFor({ timeout: 30_000 });
      else await page.getByText("Your passkey guards this account").waitFor({ timeout: 30_000 });
    });
    if (failures.length) break;
  }
  await check("the guardian still decides", async () => {
    await page.getByText("1 minute").click();
    await page.locator(".feed li", { hasText: "The wait is now 12 ledgers" }).waitFor({ timeout: 60_000 });
  });
  assert.deepEqual(failures, []);
} catch (error) {
  await page.screenshot({ path: "failed-lost.png", fullPage: true });
  throw error;
} finally {
  await browser.close();
}
