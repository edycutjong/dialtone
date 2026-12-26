/** docs/PROOF.md, written from the recorded run so the two cannot disagree. */
import { explorer } from "@dialtone/core/chain";
import type { Proof, Step } from "./prove.ts";

const tx = (hash: string) => `[\`${hash.slice(0, 8)}\`](${explorer.tx(hash)})`;
const contract = (id: string) => `[\`${id}\`](${explorer.contract(id)})`;

function stepRow(step: Step, i: number): string {
  const result =
    step.outcome === "accepted"
      ? "accepted"
      : `**refused**: \`${step.error}\` (${step.code}) by ${step.raisedBy}`;
  return `| ${i + 1} | ${step.what} | ${step.signedBy} | ${result} | ${step.ledger} | ${tx(step.tx)} |`;
}

const stepTable = (steps: Step[]) =>
  ["| # | What | Signed by | Result | Ledger | Transaction |", "|---|---|---|---|---|---|"]
    .concat(steps.map(stepRow))
    .join("\n");

export function renderProof(proof: Proof, deployment: any): string {
  const { payeeRegistry, payeeCooloff } = deployment.contracts;
  const of = (account: Step["account"]) => proof.steps.filter((step) => step.account === account);
  const refused = proof.steps.filter((step) => step.outcome === "refused");

  return `# Proof on testnet

Written by \`pnpm prove\` from the run of ${proof.ranAt.slice(0, 16).replace("T", " ")} UTC. The same data is in
[\`evidence/testnet-proof.json\`](../evidence/testnet-proof.json).

**Every refusal below is a real failed transaction on the ledger**, not a simulation: ${refused.length} refused,
${proof.steps.length - refused.length} accepted. Check them all with:

\`\`\`sh
pnpm i && pnpm verify
\`\`\`

## Contracts

| Contract | Testnet address |
|---|---|
| \`payee-registry\` | ${contract(payeeRegistry.id)} |
| \`payee-cooloff\` | ${contract(payeeCooloff.id)} |
| OpenZeppelin spending limit v0.8.0 | ${contract(deployment.openzeppelin.spendingLimit)} |
| OpenZeppelin Ed25519 verifier | ${contract(deployment.openzeppelin.ed25519Verifier)} |

The accounts run OpenZeppelin's smart account v0.8.0, unchanged (WASM \`${deployment.openzeppelin.accountWasmHash.slice(0, 8)}…\`).

## Account 1: timed hold

${contract(proof.accounts["timed hold"])}

A new payee waits ${proof.holdLedgers} ledgers. That is about two minutes, short enough to watch; a real account
would use about a day. The cap is ${proof.capXlm} XLM a day.

${stepTable(of("timed hold"))}

What each person had, before and after:

| | Before | After |
|---|---|---|
${proof.balances.map((b) => `| ${b.who} | ${b.beforeXlm} XLM | ${b.afterXlm} XLM |`).join("\n")}

## Account 2: approval mode

${contract(proof.accounts["approval mode"])}

Here time releases nobody. Only the guardian does.

${stepTable(of("approval mode"))}

## How a refusal gets on the ledger

A wallet simulates a call first, and simulation stops a refused one, so nothing is sent. To put the refusal on
the ledger, the script signs the call, takes the resource list from an allowed call under the same rule, and
submits without a passing simulation. The transaction fails and pays its fee. \`Chain.attempt\` in
[\`packages/core/src/chain/chain.ts\`](../packages/core/src/chain/chain.ts) does this, and throws if the ledger's
error differs from the simulated one.

The network itself reports any refusal by an account as \`Error(Auth, InvalidAction)\`. The named error is in the
transaction's diagnostic events:

\`\`\`sh
stellar tx fetch events --network testnet --hash ${refused.find((s) => s.error === "PayeeStillHolding")?.tx}
\`\`\`

## What this does not show

- The guardian here is a throwaway Ed25519 key, not a passkey.
- The keys and accounts were made for this run, on one machine. Nobody outside the project took part.
- Testnet only. The contracts have not been audited.
- Testnet's public RPC keeps diagnostic events for about a week. After that, \`pnpm verify\` can still
  confirm that each transaction succeeded or failed, but not the error name. \`pnpm prove\` makes a new set.

## Setup transactions

| Account | What | Ledger | Transaction |
|---|---|---|---|
| | Upload and deploy \`payee-registry\` | ${payeeRegistry.ledger} | ${tx(payeeRegistry.uploadTx)} ${tx(payeeRegistry.deployTx)} |
| | Upload and deploy \`payee-cooloff\` | ${payeeCooloff.ledger} | ${tx(payeeCooloff.uploadTx)} ${tx(payeeCooloff.deployTx)} |
${proof.setup.map((s) => `| ${s.account} | ${s.what} | ${s.ledger} | ${tx(s.tx)} |`).join("\n")}
`;
}
