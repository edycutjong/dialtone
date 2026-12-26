/** The way to the guardian's own phone: a link that can look, and holds no key. */
import { useEffect, useState } from "react";
import { watchLink } from "../session/link.ts";
import type { AccountRecord } from "../session/record.ts";
import { BellIcon } from "./icons.tsx";

export function SecondDevice({ record }: { record: AccountRecord }) {
  const [done, setDone] = useState("");
  const link = watchLink(location.origin, { account: record.account, from: record.openedAt });
  const owned = record.guardian.passkey && !record.guardian.secret;
  // On a phone the code cannot be scanned, but the link can be sent.
  const send = matchMedia("(pointer: coarse)").matches && "share" in navigator;
  const pass = async () => {
    try {
      await (send ? navigator.share({ title: "Watch this account", url: link }) : navigator.clipboard.writeText(link));
      setDone(send ? "Sent" : "Copied");
    } catch {
      setDone("");
    }
  };
  return (
    <section className="second">
      <div>
        <h2>Watch it from your own phone</h2>
        <p>
          You are not always at this screen. Scan the code, and press “Let it ring” there. That phone then rings when someone new is asked for, while the page stays open and the screen is on.
        </p>
        <p>
          The link holds the account’s address and no key.{" "}
          {owned
            ? "It can look. To cancel from there, that phone needs your passkey too."
            : "It can only look. Once a passkey guards the account, a phone that has the passkey can cancel too."}
        </p>
        <p className="small">So far we have tried this between two Chrome windows, not between two real devices.</p>
        <div className="second__do">
          <button type="button" className="button" onClick={() => void pass()}>{done || (send ? "Send the link" : "Copy the link")}</button>
          <a className="button button--quiet" href={link} target="_blank" rel="noreferrer"><BellIcon /> Open it in a new tab</a>
        </div>
      </div>
      <Code text={link} />
    </section>
  );
}

function Code({ text }: { text: string }) {
  const [code, setCode] = useState<{ size: number; path: string }>();
  useEffect(() => {
    void import("uqr").then(({ encode }) => {
      const { data, size } = encode(text, { ecc: "M", border: 0 });
      const path = data.flatMap((row, y) => row.flatMap((dark, x) => (dark ? [`M${x} ${y}h1v1h-1z`] : []))).join("");
      setCode({ size, path });
    });
  }, [text]);
  return (
    <div className="second__code">
      {code && (
        <svg viewBox={`-2 -2 ${code.size + 4} ${code.size + 4}`} role="img" aria-label="A QR code of the link" shapeRendering="crispEdges">
          <path d={code.path} />
        </svg>
      )}
    </div>
  );
}
