/** docs/PROOF.md, written from the recorded run so the two cannot disagree. */
import { explorer } from "@dialtone/core/chain";
import type { Deployment } from "./deployment.ts";
import type { AccountName, Proof, Step } from "./prove.ts";

const tx = (hash: string) => `[\`${hash.slice(0, 8)}\`](${explorer.tx(hash)})`;
const contract = (id: string) => `[\`${id}\`](${explorer.contract(id)})`;

const table = (header: string[], rows: (string | number)[][]) =>
  [header, header.map(() => "---"), ...rows].map((row) => `| ${row.join(" | ")} |`).join("\n");

export function renderProof(proof: Proof, deployment: Deployment): string {
  const { payeeRegistry, payeeCooloff } = deployment.contracts;
  const { accountWasmHash, ed25519Verifier, spendingLimit } = deployment.openzeppelin;
  const names: Record<string, string> = {
    [payeeRegistry.id]: "`payee-registry`",
    [payeeCooloff.id]: "`payee-cooloff`",
    [spendingLimit]: "OpenZeppelin's spending limit",
    [proof.accounts["timed hold"].address]: "the smart account",
    [proof.accounts["approval mode"].address]: "the smart account",
  };

  const stepTable = (account: AccountName) =>
    table(
      ["#", "What", "Signed by", "Result", "Ledger", "Transaction"],
      proof.steps
        .filter((step) => step.account === account)
        .map((step, i) => [i + 1, step.what, step.signedBy, result(step), step.ledger, tx(step.tx)]),
    );
  const result = ({ refusal }: Step) =>
    refusal
      ? `**refused**: \`${refusal.error}\` (${refusal.code}) by ${names[refusal.raisedBy]}`
      : "accepted";

  const refused = proof.steps.filter((step) => step.refusal);
  const only = (what: (text: string) => boolean, outcome: Step["outcome"]) => {
    const found = proof.steps.filter(
      (step) => step.account === "timed hold" && step.outcome === outcome && what(step.what),
    );
    if (found.length !== 1) throw new Error(`Expected one such step, found ${found.length}`);
    return found[0]!;
  };
  const duringHold = only((text) => text.includes("during the hold"), "refused");
  const selfApproval = only((text) => text === "Approve Kevin with the phone key", "refused");
  const afterHold = only((text) => text === "Pay Kevin 1 XLM after the hold", "accepted");

  return `# Proof on testnet

Run on ${proof.ranAt.slice(0, 10)}. Written by \`pnpm prove\` from [the record](../evidence/testnet-proof.json) of that run.

**The threat:** someone has stolen the key that the phone pays with. They can sign anything it can sign.

**What the contracts promise:** that key cannot pay a new payee until the hold has passed. It cannot pay an address that
was never listed, spend past the cap, or act as the guardian. If the guardian cancels a payee, the key cannot pay them or
ask for them again until a cooldown has passed, and then the hold starts over.

## Start here

1. ${tx(duringHold.tx)}: the key tries to pay Kevin, a new payee, during the hold. **Refused.**
2. ${tx(selfApproval.tx)}: the key tries to approve Kevin itself. **Refused.**
3. ${tx(afterHold.tx)}: the same payment to Kevin, after the hold. **Accepted.**

All ${refused.length} refusals on this page are failed transactions on the ledger, not simulations. The explorer shows that
they failed. To check why, and that each one did what this page says, run:

\`\`\`sh
pnpm i && pnpm verify
\`\`\`

It needs Node 22.18 or later, pnpm, and no keys. It fetches every transaction in the two account tables below and
compares its contract, function, arguments, account, rule, signers, ledger and error with the record.

## Contracts

${table(
  ["Contract", "Testnet address"],
  [
    ["`payee-registry`", contract(payeeRegistry.id)],
    ["`payee-cooloff`", contract(payeeCooloff.id)],
    ["OpenZeppelin spending limit v0.8.0", contract(spendingLimit)],
    ["OpenZeppelin Ed25519 verifier", contract(ed25519Verifier)],
  ],
)}

The accounts run OpenZeppelin's smart account v0.8.0, unchanged (WASM \`${accountWasmHash.slice(0, 8)}…\`).

## Account 1: timed hold

${contract(proof.accounts["timed hold"].address)}

A new payee waits ${proof.holdLedgers} ledgers. That is about two minutes, short enough to watch. A family would set about a
day. The cap is ${proof.capXlm} XLM a day. A cancelled payee cannot be asked for again for ${proof.cooldownLedgers} ledgers, about
${Math.round((proof.cooldownLedgers * 5) / 60)} minutes.

${stepTable("timed hold")}

What each person had, before and after:

${table(
  ["", "Before", "After"],
  proof.balances.map((b) => [b.who, `${b.beforeXlm} XLM`, `${b.afterXlm} XLM`]),
)}

## Account 2: approval mode

${contract(proof.accounts["approval mode"].address)}

While approval mode is on, time releases nobody. Only the guardian does. The last two steps switch it off.

${stepTable("approval mode")}

## How a refusal gets on the ledger

A wallet simulates a call before sending it, and simulation stops a refused one, so normally nothing is sent. To
put the refusal on the ledger, the script signs the call, takes the resource list from an allowed call under the
same rule, and submits it anyway. The transaction fails and pays its fee. \`Chain.attempt\` in
[\`chain.ts\`](../packages/core/src/chain/chain.ts) does this, and throws if the ledger's error differs from the
simulated one.

When an account refuses a call, the network's own error is only \`Error(Auth, InvalidAction)\`. The contract's error
is in the diagnostic events. With Stellar CLI 30, in the week after the run:

\`\`\`sh
stellar tx fetch events --network testnet --hash ${duringHold.tx}
\`\`\`

Look for \`"error":{"contract":${duringHold.refusal?.code}}\`, which is \`${duringHold.refusal?.error}\`.

## Limits

- **The hold buys time; the guardian has to use it.** A payee nobody cancels becomes payable when the hold ends,
  and a thief can then pay them up to the cap, window after window. In approval mode nobody becomes payable without
  the guardian.
- Cancelling is not forever. After the cooldown the key can ask for the same address again, and the guardian has to
  cancel it again.
- This run alerts nobody. The web app's watch page can ring when a new payee starts to wait: after someone
  presses “Let it ring” there, and only while the page stays open.
- The guardian on this page is a throwaway Ed25519 key, not a passkey.
- Keys and accounts were made for this run, on one machine. Nobody outside the project took part.
- The contracts have not been audited. Everything here is on testnet with test XLM.
- The public RPC keeps diagnostic events for a week. After that the network still confirms every transaction and
  that it failed, but the name of the error comes from
  [our record](../evidence/testnet-proof.json), with the raw events saved
  [beside it](../evidence/testnet-diagnostics.json).
- A testnet reset would erase everything on this page, OpenZeppelin's contracts included.

## Setup transactions

${table(
  ["Account", "What", "Ledger", "Transaction"],
  [
    ...(
      [
        ["`payee-registry`", payeeRegistry],
        ["`payee-cooloff`", payeeCooloff],
      ] as const
    ).flatMap(([name, { upload, deploy }]) => [
      ["", `Upload ${name}`, upload.ledger, tx(upload.tx)],
      ["", `Deploy ${name}`, deploy.ledger, tx(deploy.tx)],
    ]),
    ...proof.setup.map((s) => [s.account, s.what, s.ledger, tx(s.tx)]),
  ],
)}
`;
}
