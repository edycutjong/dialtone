/**
 * Checks that everything a visitor can touch is alive: every link answers, and
 * every kind of link, button and choice changes when the mouse is over it and
 * when the keyboard lands on it. It opens a testnet account to reach the ones
 * that need it.
 *
 *   node e2e/touch.ts [url]
 */
import { chromium, type Locator } from "playwright-core";

const url = (process.argv[2] ?? "http://localhost:4173").replace(/\/$/, "");
const browser = await chromium.launch({ channel: "chrome" });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const faults: string[] = [];
const links = new Set<string>();
let checked = 0;

async function look(target: Locator) {
  const box = await target.boundingBox();
  if (!box) throw new Error("not on the page");
  const [x, y] = [Math.max(0, box.x - 10), Math.max(0, box.y - 10)];
  return page.screenshot({ clip: { x, y, width: box.width + 20, height: box.height + 20 } });
}

async function touch(name: string, selector: string) {
  const target = page.locator(selector).first();
  try {
    await target.scrollIntoViewIfNeeded({ timeout: 5000 });
    await page.mouse.move(2, 2);
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await page.waitForTimeout(900);
    const before = await look(target);
    await target.hover({ timeout: 5000 });
    await page.waitForTimeout(450);
    const over = !before.equals(await look(target));
    await page.mouse.move(2, 2);
    await page.waitForTimeout(450);
    await page.keyboard.press("Shift"); // so that the focus counts as coming from the keyboard
    await target.focus();
    await page.waitForTimeout(300);
    const focused = !before.equals(await look(target));
    checked += 1;
    console.log(`${over ? "hover" : "-----"}  ${focused ? "focus" : "-----"}  ${name}`);
    if (!over) faults.push(`${name}: nothing changes under the mouse`);
    if (!focused) faults.push(`${name}: nothing changes on keyboard focus`);
  } catch (error) {
    faults.push(`${name}: ${(error as Error).message.split("\n")[0]}`);
  }
}

async function visit(path: string) {
  await page.goto(url + path, { waitUntil: "networkidle" });
  await gather();
}

async function gather() {
  for (const href of await page.locator("a[href]").evaluateAll((all) => all.map((a) => (a as HTMLAnchorElement).href))) links.add(href);
}

await page.emulateMedia({ reducedMotion: "reduce" });
await visit("/");
await touch("home: brand", ".brand");
await touch("home: menu", ".top nav a");
await touch("home: main button", ".button--main");
await touch("home: second button", ".button:not(.button--main)");
await touch("home: role card", ".role");
await touch("home: link in the text", 'main a[href*="ftc.gov"]');
await touch("home: hash on a slip", ".slip a.hash");

await visit("/guardian");
await touch("guardian: open an account", ".button--main");
await page.locator(".button--main").first().click();
await page.locator(".choice").first().waitFor({ timeout: 120_000 });
await page.waitForTimeout(3000);
await gather();
await touch("guardian: choice", ".choice:has(input:not(:checked))");
await touch("guardian: throw away", "button.link");
await touch("guardian: passkey", ".passkey .button");
await touch("guardian: account link", "main a.typed");
await touch("guardian: copy the link to watch", ".second__do button");
await touch("guardian: open the link to watch", ".second__do a");
const watch = new URL((await page.locator(".second__do a").getAttribute("href"))!);

await visit(watch.pathname + watch.hash);
await page.getByText("All quiet.").waitFor({ timeout: 60_000 });
await gather();
await touch("watch: let it ring", ".bell .button");
await touch("watch: transaction", ".feed a.hash");

await visit("/attack");
await touch("thief: try all", ".button--main");
await touch("thief: one attack", ".attacks button");

await visit("/call");
const receiver = page.locator("button", { hasText: /pick up/i }).first();
await touch("phone: sound", ".phone__sound");
await touch("phone: pick up", ".phone .button--light");
await receiver.click();
await page.locator(".ideas button:not([disabled])").first().waitFor({ timeout: 60_000 });
await page.waitForTimeout(1500);
await touch("phone: idea", ".ideas button");
await touch("phone: key", ".key");
await page.locator(".phone form input").fill("Send five to Mama");
await touch("phone: say", ".button--light:not([disabled])");
await touch("phone: microphone", ".round");
await gather();
await browser.close();

const home = new URL(url).host;
for (const href of links) {
  const { host, pathname, hash } = new URL(href);
  const answer = await fetch(href, { headers: { "user-agent": "Mozilla/5.0" }, redirect: "follow" }).catch((error: Error) => error);
  const good = answer instanceof Response && answer.status === 200;
  // On the page that watches, what comes after the # is an account.
  if (host === home && good && hash && pathname !== "/watch") {
    if (!(await (answer as Response).text()).includes(`id="${hash.slice(1)}"`)) faults.push(`${pathname}${hash}: no such place on the page`);
  }
  if (!good) faults.push(`${href}: ${answer instanceof Response ? answer.status : answer.message}`);
}
console.log(`\n${checked} things touched, ${links.size} links opened, ${faults.length} faults`);
for (const fault of faults) console.log(`  ${fault}`);
process.exitCode = faults.length ? 1 : 0;
