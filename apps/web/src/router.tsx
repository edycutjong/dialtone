/** Four pages and one account: moving between them must not reload it. */
import { type MouseEvent, type ReactNode, useSyncExternalStore } from "react";

export type Path = "/" | "/call" | "/guardian" | "/attack" | "/watch";

const listeners = new Set<() => void>();
const notify = () => listeners.forEach((listener) => listener());

export function go(to: Path): void {
  history.pushState(null, "", to);
  scrollTo(0, 0);
  notify();
}
export function usePath(initial: string): string {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      window.addEventListener("popstate", listener);
      return () => {
        listeners.delete(listener);
        window.removeEventListener("popstate", listener);
      };
    },
    () => location.pathname.replace(/\/$/, "") || "/",
    () => initial,
  );
}

export function Link({ to, children, ...rest }: { to: Path; children: ReactNode; className?: string; "aria-current"?: "page" }) {
  const follow = (event: MouseEvent) => {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.button) return;
    event.preventDefault();
    go(to);
  };
  return <a href={to} onClick={follow} {...rest}>{children}</a>;
}
