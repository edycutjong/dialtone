import assert from "node:assert/strict";
import { test } from "node:test";
import { readLink, watchLink } from "../src/session/link.ts";

const account = `C${"A2".repeat(27)}B`;

test("the link to watch an account reads back as the account and its first ledger", () => {
  const link = new URL(watchLink("https://dialtone.edycu.dev", { account, from: 6_457_520 }));
  assert.equal(link.pathname, "/watch");
  assert.equal(link.search, "", "what comes after the # is all there is: it never reaches a server");
  assert.deepEqual(readLink(link.hash), { account, from: 6_457_520 });
});

test("anything else is not a link to watch", () => {
  for (const hash of ["", "#", "#main", `#${account}`, `#${account}.`, `#${account}.x`, `#G${account.slice(1)}.1`, `#${account}A.1`, `#${account}.1.2`]) {
    assert.equal(readLink(hash), undefined, hash);
  }
});
