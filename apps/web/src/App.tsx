import { useEffect, useRef, useState } from "react";
import { HORIZON, SOURCE } from "./facts.ts";
import { Attack } from "./pages/Attack.tsx";
import { Call } from "./pages/Call.tsx";
import { Guardian } from "./pages/Guardian.tsx";
import { Home } from "./pages/Home.tsx";
import { Watch } from "./pages/Watch.tsx";
import { Fallback } from "./parts/Fallback.tsx";
import { HandsetIcon, KeyIcon, ShieldIcon } from "./parts/icons.tsx";
import { ROUTES } from "./routes.ts";
import { Link, usePath } from "./router.tsx";
import { restore, session, useStore } from "./session/store.ts";

const PAGES = { "/": Home, "/call": Call, "/guardian": Guardian, "/attack": Attack, "/watch": Watch };
const TABS = [
  { to: "/call", name: "Phone", Icon: HandsetIcon },
  { to: "/guardian", name: "Guardian", Icon: ShieldIcon },
  { to: "/attack", name: "Thief", Icon: KeyIcon },
] as const;

export function App({ path: initial }: { path: string }) {
  const path = usePath(initial);
  const { payees } = useStore();
  const Page = PAGES[path as keyof typeof PAGES] ?? Home;
  const waiting = Object.values(payees).filter(({ state }) => state === "Holding" || state === "AwaitingApproval").length;

  // The page that watches is for a device with no account of its own.
  const watching = path === "/watch";
  useEffect(() => {
    if (watching) return;
    restore();
    // Fetched early, so that opening an account does not wait for it.
    const timer = setTimeout(() => void session().catch(() => {}), 1_500);
    return () => clearTimeout(timer);
  }, [watching]);
  const shown = useRef(path);
  useEffect(() => {
    document.title = (ROUTES[path as keyof typeof ROUTES] ?? ROUTES["/"]).title;
    if (shown.current === path) return;
    shown.current = path;
    // The page changed without a reload, so say so to a screen reader.
    const heading = document.querySelector("h1");
    heading?.setAttribute("tabindex", "-1");
    heading?.focus({ preventScroll: true });
  }, [path]);

  return (
    <>
      <a className="skip" href="#main">Skip to the page</a>
      <header className="top">
        <Link to="/" className="brand" {...(path === "/" && { "aria-current": "page" as const })}>
          <img src="/icon.svg" alt="" width="44" height="44" />
          <span>Dial<i>tone</i></span>
        </Link>
        {!watching && <nav aria-label="Pages">
          {TABS.map(({ to, name, Icon }) => (
            <Link key={to} to={to} {...(path === to && { "aria-current": "page" as const })}>
              <Icon />
              {name}
              {to === "/guardian" && waiting > 0 && <b className="badge">{waiting}<span className="hidden"> waiting</span></b>}
            </Link>
          ))}
        </nav>}
        <Ticker />
      </header>
      <div id="main" key={path} className="turn">
        <Fallback>
          <Page />
        </Fallback>
      </div>
      <footer className="source">
        <a href={SOURCE} target="_blank" rel="noreferrer">Source, Apache-2.0</a>
        <a href={`${SOURCE}/blob/main/docs/PROOF.md`} target="_blank" rel="noreferrer">Proof on testnet, transaction by transaction</a>
      </footer>
    </>
  );
}

/** The ledger Stellar is on right now. */
function Ticker() {
  const [ledger, setLedger] = useState<number>();
  useEffect(() => {
    let over = false;
    const ask = async () => {
      if (document.hidden) return;
      const now = await fetch(`${HORIZON}/`).then((reply) => reply.json(), () => undefined) as { history_latest_ledger?: number } | undefined;
      if (!over && now?.history_latest_ledger) setLedger(now.history_latest_ledger);
    };
    void ask();
    const timer = setInterval(() => void ask(), 6_000);
    return () => {
      over = true;
      clearInterval(timer);
    };
  }, []);
  return (
    <p className="ticker">
      <span>Stellar testnet</span>
      <span className="typed" key={ledger}>{ledger ? <><span className="ticker__word">ledger </span>{ledger.toLocaleString("en-US")}</> : "…"}</span>
    </p>
  );
}
