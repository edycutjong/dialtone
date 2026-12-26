/** What a page shows if it cannot be drawn, so that a fault is never a blank screen. */
import { Component, type ReactNode } from "react";
import { writeRecord } from "../session/record.ts";

export class Fallback extends Component<{ children: ReactNode }, { failed: boolean }> {
  override state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  override render() {
    if (!this.state.failed) return this.props.children;
    const startAgain = () => {
      writeRecord(undefined);
      location.reload();
    };
    return (
      <main className="page">
        <header className="page__head">
          <h1>Bad line.</h1>
          <p role="alert">This page stopped working. Nothing more is sent from it until you reload.</p>
        </header>
        <p><button type="button" className="button button--main" onClick={() => location.reload()}>Reload the page</button></p>
        <p>Still broken? <button type="button" className="link" onClick={startAgain}>Leave this browser’s test account behind, and start again</button></p>
      </main>
    );
  }
}
