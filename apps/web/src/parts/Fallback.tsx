/** What a page shows if it cannot be drawn, so that a fault is never a blank screen. */
import { Component, type ReactNode } from "react";
import { readRecord, writeRecord } from "../session/record.ts";

export class Fallback extends Component<{ children: ReactNode }, { failed: boolean }> {
  override state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  override render() {
    if (!this.state.failed) return this.props.children;
    // The watching page is about an account this browser may not have opened.
    const saved = location.pathname.startsWith("/watch") ? undefined : readRecord();
    const startAgain = () => {
      writeRecord(undefined);
      location.reload();
    };
    return (
      <main className="page">
        <header className="page__head">
          <h1>Bad line.</h1>
          <p role="alert">This page stopped working. Reload it. Anything you had already started may still reach Stellar.</p>
        </header>
        <p><button type="button" className="button button--main" onClick={() => location.reload()}>Reload the page</button></p>
        {saved && (
          <p>
            Still broken? <button type="button" className="link" onClick={startAgain}>Leave this browser’s test account behind, and start again</button>
            {saved.guardian?.passkey && " This browser will no longer be able to open its guardian page."}
          </p>
        )}
      </main>
    );
  }
}
