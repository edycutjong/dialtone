# Try Dialtone

Everything below runs on Stellar testnet with test money. Nothing needs a key, a wallet or an account.

**The claim to test:** the key the phone pays with cannot pay a new payee until the hold has passed.

## 1. In a browser (about 2 minutes)

Open [dialtone.edycu.dev/call](https://dialtone.edycu.dev/call) and press **Pick up the phone**. The PIN is `2468`. The web demo's wait is 2 minutes: do the first four rows inside it, or press **Start over**.

| You do | You should see |
| --- | --- |
| Say or type `Send five lumens to Mama`, then the PIN | **CLEARED**, with a link to the transaction |
| `Add Kevin`, **Key it in for me**, PIN | **HOLDING**, until a ledger number |
| `Pay Kevin one lumen`, PIN | **REFUSED**, `PayeeStillHolding` 4150. Open the link: the transaction failed on the ledger |
| Go to **Guardian**, press **Cancel Kevin** | Kevin stops waiting, and **What the account did** records it |
| Go back to **Phone**, `Pay Kevin one lumen`, PIN | **REFUSED**, `PayeeNotActive` 4152 |
| Go to **Thief**, press **Try all eight** | Your phone's secret key, and what the account answers to each try |

More on the Guardian page: **Use my passkey** hands control to a passkey; **Wait for my OK** holds every new name until you say yes; and you can follow the account from a second screen (scan the QR code, or **Open it in a new tab**; tried so far between two Chrome windows, not two real devices). Press **Let it ring** there, and it rings when a new name is asked for.

## 2. In a terminal (about 2 minutes each)

```sh
git clone https://github.com/edycutjong/dialtone.git && cd dialtone
pnpm i && pnpm demo
```

It opens two accounts. On one, a new payee waits about a minute. On the other, a new payee waits for the guardian. The first payments go to both. The guardian then cancels Eve on the first account and approves Kevin on the second. These are the result lines of [a run on 26 December 2026 (UTC)](evidence/demo-run.txt):

```text
1. Pay someone the guardian knows
  Account 1, timed hold
  [CLEARED]   Pay Mama 5 XLM
  Account 2, guardian approves: the same call
  [CLEARED]   Pay Mama 5 XLM
2. Add someone new, and try to pay them at once
  Account 1, timed hold
  [HOLDING]   New payee: Kevin  until ledger 6459428
  Account 2, guardian approves: the same call
  [HOLDING]   New payee: Kevin  until the guardian says yes
  Account 1, timed hold
  [REFUSED]   Pay Kevin 5 XLM  PayeeStillHolding (4150): a new payee, still on hold
  Account 2, guardian approves
  [REFUSED]   Pay Kevin 5 XLM  PayeeAwaitingApproval (4151): a new payee, not approved yet
3. The guardian sees a name they do not like
  Account 1, timed hold
  [HOLDING]   New payee: Eve  until ledger 6459430
  [CANCELLED] Cancel Eve  signed by the guardian's key
4. Everyone waits
5. The same payments again
  Account 1, timed hold
  [CLEARED]   Pay Kevin 1 XLM
  [REFUSED]   Pay Eve 1 XLM  PayeeNotActive (4152): not on the account's list
  [REFUSED]   New payee: Eve  InCooldown (4107): cancelled a short while ago
  Account 2, guardian approves
  [REFUSED]   Pay Kevin 1 XLM  PayeeAwaitingApproval (4151): a new payee, not approved yet
  [APPROVED]  Approve Kevin  signed by the guardian's key
  [CLEARED]   Pay Kevin 1 XLM
  Account 1, timed hold: Mama 5 XLM, Kevin 1, Eve 0. 94 XLM left.
  Account 2, guardian approves: Mama 5 XLM, Kevin 1, Eve 0. 94 XLM left.

4 payments cleared and 5 requests refused in 127 seconds.
```

The full output also shows what the caller says, what the line answers, and an explorer link under every result.

```sh
pnpm attack
```

It prints a working phone key, then signs the attacks a thief would try: nine refusals land as failed transactions, and 31 calls are simulated, of which 29 are refused and 2 are what a phone is for. It also shows the limit of the idea: **if nobody cancels, the thief can be paid once the hold ends, but never more than the daily cap.** Add `--all` to see every function it tried, or pass your own testnet address as the thief. [A saved run](evidence/attack-run.txt) is in the repo, with the key removed.

## 3. Check the record (about 10 seconds)

```sh
pnpm verify
```

It fetches the 24 transactions of the recorded run and compares each with [the record](evidence/testnet-proof.json), and checks that [`docs/PROOF.md`](docs/PROOF.md) says the same.

## Why did a transaction fail?

Open [Stellar Lab](https://lab.stellar.org/transaction/dashboard), choose Testnet and paste the hash. When an account refuses a call, the top-level error is only `Error(Auth, InvalidAction)`; the contract's own error is in the diagnostic events. The public RPC keeps those for about 7 days.

| Code | Name | Meaning |
| --- | --- | --- |
| 4150 | `PayeeStillHolding` | New payee, still on hold |
| 4151 | `PayeeAwaitingApproval` | The guardian has not said yes |
| 4152 | `PayeeNotActive` | Not on the list, or cancelled |
| 4153 | `NotWhitelistedCall` | The phone key may not make this call |
| 4155 | `NoSigner` | Nobody signed the call |
| 3016 | `UnauthorizedSigner` | Signed by a key the rule does not know |
| 4107 | `InCooldown` | Cancelled a short while ago |
| 3221 | `SpendingLimitExceeded` | Over the daily cap |
| 3002 | `UnvalidatedContext` | No rule lets this key do that |

## What is not here

No phone line, no push alerts, no audit, no real users. The family is made up. See "What is real, and what is a stand-in" in the [README](README.md#what-is-real-and-what-is-a-stand-in).
