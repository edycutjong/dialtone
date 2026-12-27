<div align="center">
  <img src="docs/assets/icon.svg" alt="Dialtone icon: a telephone whose handset is the handle of a rubber stamp" width="120">
  <h1>Dialtone ☎️</h1>
  <p><em>Phone payments for an elderly parent: a new name has to wait, even if a thief has the phone's key.</em></p>
  <picture>
    <source media="(prefers-reduced-motion: reduce)" srcset="docs/assets/readme-hero.jpg">
    <img src="docs/assets/readme-hero-animated.webp" width="100%" alt="A telephone, a brass key and three paper slips. Pay Mama 5 is stamped CLEARED, new payee Kevin is stamped HOLDING. A rubber stamp comes down on Pay Kevin 1 and leaves REFUSED, PayeeStillHolding 4150.">
  </picture>

  <p>The parent says or types <b>"send five to Mama"</b>. A new name has to wait, and their adult child can say no.<br>
  The wait is a rule on a Stellar smart account, so it holds even if our app is bypassed.<br>
  <a href="https://dialtone.edycu.dev/attack">Take the phone's secret key and try to steal</a>, or see <a href="https://stellar.expert/explorer/testnet/tx/102218ed90737954a46d933fbc3f4f210b3da944879280986725afbc9a8afc49">the network refusing a correctly signed payment</a>.</p>

  <p>One command, with Node 22.18+ and pnpm, no keys, no wallet:<br>
  <code>git clone https://github.com/edycutjong/dialtone.git && cd dialtone && pnpm i && pnpm demo</code></p>

  [![Main page](https://img.shields.io/badge/📞_Main-Page-b3261e?style=for-the-badge)](https://dialtone.edycu.dev)
  [![Film on YouTube](https://img.shields.io/badge/YouTube-Film-ff0000?style=for-the-badge&logo=youtube&logoColor=white)](https://youtu.be/hQxraBlFn3k)
  [![Dialtone on DoraHacks](https://img.shields.io/badge/DoraHacks-BUIDL-f57c00?style=for-the-badge)](https://dorahacks.io/build/56816/)
  [![Article on DEV](https://img.shields.io/badge/DEV-Article-0a0a0a?style=for-the-badge&logo=devdotto&logoColor=white)](https://dev.to/edycutjong/how-to-prove-a-payment-was-refused-putting-a-failed-transaction-on-stellar-on-purpose-3hj8)
  [![Post on X](https://img.shields.io/badge/X-Post-000000?style=for-the-badge&logo=x&logoColor=white)](https://x.com/edycutjong/status/2137013150256181700)
  [![Built for Stellar Hacks: Full Orbit](https://img.shields.io/badge/DoraHacks-Stellar_Hacks:_Full_Orbit-8b5cf6?style=for-the-badge)](https://dorahacks.io/hackathon/stellar-hacks-full-orbit/detail)

  ![Stellar testnet](https://img.shields.io/badge/Stellar-testnet-000000?style=flat&logo=stellar)
  ![Soroban](https://img.shields.io/badge/Soroban_SDK-28-7b61ff?style=flat)
  ![Rust](https://img.shields.io/badge/Rust-1.97-000000?style=flat&logo=rust)
  ![TypeScript](https://img.shields.io/badge/TypeScript-5.9-3178c6?style=flat&logo=typescript&logoColor=white)
  ![React](https://img.shields.io/badge/React-19-149eca?style=flat&logo=react&logoColor=white)
  [![License](https://img.shields.io/badge/License-Apache--2.0-blue?style=flat)](LICENSE)

  [![CI](https://github.com/edycutjong/dialtone/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/edycutjong/dialtone/actions/workflows/ci.yml)
  [![CodeQL](https://github.com/edycutjong/dialtone/actions/workflows/codeql.yml/badge.svg?branch=main)](https://github.com/edycutjong/dialtone/actions/workflows/codeql.yml)
  [![Release](https://img.shields.io/github/v/release/edycutjong/dialtone?sort=semver&label=release)](https://github.com/edycutjong/dialtone/releases/latest)
  [![Deployment](https://img.shields.io/github/deployments/edycutjong/dialtone/production?label=deployment)](https://github.com/edycutjong/dialtone/deployments/production)

</div>

---

## 📸 See it in Action

<picture>
  <source media="(prefers-reduced-motion: reduce)" srcset="docs/assets/demo-loop.jpg">
  <img src="docs/assets/demo-loop.webp" width="100%" alt="Two moments from the live Dialtone site on Stellar testnet. First, the call page: Kevin is stamped HOLDING, the right PIN is pressed, and Pay Kevin 1 XLM is stamped REFUSED, PayeeStillHolding 4150. Then the Thief page: Try all eight is pressed, all eight tries come back REFUSED, and the thief's pocket reads 0 XLM.">
</picture>

<sub>The live site on Stellar testnet, with test money. No sound. Typed, not spoken. The waits are sped up where the label says so, and the secret key is covered. The thief has 0 XLM <b>while the hold lasts</b>; after it, a payee nobody cancelled can be paid, by design.</sub>

**In a browser, about two minutes, nothing to install:** open [dialtone.edycu.dev/call](https://dialtone.edycu.dev/call), press **Pick up the phone**, and:

1. Say or type `Send five lumens to Mama`, then PIN `2468`. The account pays her. **CLEARED.**
2. `Add Kevin`, press **Key it in for me**, PIN. Kevin is on hold. **HOLDING.**
3. Within 2 minutes: `Pay Kevin one lumen`, PIN. **REFUSED**, `PayeeStillHolding`, as a failed transaction you can open. (The phone says "Nothing was sent": no money moved.)
4. Open **Guardian** and press **Cancel Kevin**. Then try **Thief**, where you get the phone's secret key.

The web demo's wait is 2 minutes so you can watch it end; after that an uncancelled Kevin can be paid, by design.

The first payment takes about 25 seconds from page load, because your own testnet account is being opened.

| The call: refused during the hold | The guardian: cancel, approve, change the wait |
| --- | --- |
| ![The call page. A telephone with a keypad says "Nothing was sent. Kevin is new, and still on hold." Beside it, three paper slips stamped CLEARED, HOLDING and REFUSED with the error PayeeStillHolding 4150.](docs/assets/screen-call.webp) | ![The guardian page. "Someone is waiting": Kevin is stamped HOLDING with a countdown, and two buttons, Cancel Kevin, or I know them, let them in.](docs/assets/screen-guardian.webp) |

## 💡 The Problem & Solution

### The Problem

Scams work because the money is gone before anyone asks. Americans aged 60 and over [reported losing $3 billion to fraud in 2025](https://www.ftc.gov/news-events/news/press-releases/2026/10/ftc-issues-annual-report-congress-agencys-actions-protect-older-adults). A phone call is how many older people are comfortable asking for things, and it is also how they get talked into paying.

**Who this is for:** an elderly parent who would rather talk than tap, and the adult child who looks after them. The family in the demo (Mama, Kevin, Eve) is made up, for illustration. Nobody outside this project has used it yet.

### The Solution

- **The parent asks.** A fixed grammar turns the spoken or typed sentence into a payment, the line reads it back, and a PIN confirms it.
- **The family decides.** A new payee waits. The guardian can cancel, approve early, or require a "yes" for every new name.
- **The account enforces.** The phone holds a weak key. A policy contract on the account checks every payment it signs, so the rule does not depend on our app behaving.

### Why not a bank's new-payee delay?

The family can see the wait and end it, and the account itself enforces it: it still applies if someone skips our app and signs with the phone's key. Stellar suits this, because a smart account can run a custom policy on every call a limited key signs. The intended route, a plan and not a partnership, is a wallet or cash-out service offering it as an account type for families.

## 🏗️ Architecture & Tech Stack

[![Where a stolen key stops. The phone and a thief use the same key. The smart account checks both payments: Pay Mama 5 passes the payee-cooloff policy and the spending limit and is CLEARED. Pay Kevin 1 has the right key and signature and is REFUSED, PayeeStillHolding 4150, because the payee registry says Kevin is still on hold. The guardian can cancel a name.](docs/architecture.png)](https://dialtone.edycu.dev/architecture)


The account has three rules. The guardian's rule can do anything. The phone key has two narrow ones: **pay** (only `transfer` on the token, only to an active payee, within the cap) and **propose** (only `propose_payee` on the registry).

| Part | What it is | Where |
| --- | --- | --- |
| `payee-registry` | One list of payees per account: active, on hold, waiting for approval, or cancelled | [`contracts/payee-registry`](contracts/payee-registry/src/lib.rs) |
| `payee-cooloff` | An OpenZeppelin `Policy`: decides what the phone key may sign | [`contracts/payee-cooloff`](contracts/payee-cooloff/src/lib.rs) |
| Voice core | Grammar, read-back, payee codes, PIN. No model, no network | [`packages/core/src/voice`](packages/core/src/voice) |
| Chain core | Opens accounts, signs, submits, reads the ledger | [`packages/core/src/chain`](packages/core/src/chain) |
| Web app | React, prerendered, static on Vercel. No server of ours | [`apps/web`](apps/web) |
| Command line | `demo`, `attack`, `verify`, `prove`, `deploy:testnet`, `extend` | [`scripts`](scripts) |

Press the picture to open it as [a page](https://dialtone.edycu.dev/architecture), with every part linked to its file. Its source is [`docs/architecture.html`](docs/architecture.html).

## 🏆 Stellar Integration

| What Stellar gives us | How Dialtone uses it |
| --- | --- |
| Custom account authorization (`__check_auth`, the account's own signature check) | OpenZeppelin's smart account v0.8.0, unchanged. The rule is enforced by the network, not by our code path |
| OpenZeppelin context rules and external signers | The phone is an Ed25519 signer limited to one contract per rule ([`line.ts`](packages/core/src/chain/line.ts)) |
| The `Policy` trait | `payee-cooloff` implements `install`, `enforce` and `uninstall` ([`lib.rs:131`](contracts/payee-cooloff/src/lib.rs#L131)) |
| Cross-contract read inside authorization | The policy asks `payee_status` in the registry before letting a `transfer` through |
| OpenZeppelin spending limit | The daily cap: 20 XLM in the demo |
| WebAuthn verifier | The guardian can replace their key with a passkey |
| Stellar Asset Contract | Payments are `transfer` calls on native XLM |
| Ledger time | The hold is a ledger number, so there is no clock or cron job to trust |
| Contract events and `getEvents` | The guardian's page and watch page show what the phone asked for, read from the ledger |

Our policy moves no money: it only allows or refuses a call. Neither of our two contracts has an admin or an upgrade path.

## ⛓️ Live Deployment

**No wallet and no signup:** the page and the scripts make their own throwaway testnet accounts and fund them from Friendbot, testnet's free faucet.

| Contract (testnet) | Address |
| --- | --- |
| `payee-registry` | [`CDXWI42EBXXKLIMZCQBHHY5YDETBJS3HBMCM3MQW3SIG3MKLLYBUIGQO`](https://stellar.expert/explorer/testnet/contract/CDXWI42EBXXKLIMZCQBHHY5YDETBJS3HBMCM3MQW3SIG3MKLLYBUIGQO) |
| `payee-cooloff` | [`CA7XQCWQZUH4NVDLDCEFIUBSKLNDWTDVSVDJWITUCFIEKRL5NSPQBEKQ`](https://stellar.expert/explorer/testnet/contract/CA7XQCWQZUH4NVDLDCEFIUBSKLNDWTDVSVDJWITUCFIEKRL5NSPQBEKQ) |
| OpenZeppelin spending limit | [`CC3CEYQAP6NPNFIYSWL5MVZRCPJZGWX4XO7WDEJOUVGO2FZX5OONYPA5`](https://stellar.expert/explorer/testnet/contract/CC3CEYQAP6NPNFIYSWL5MVZRCPJZGWX4XO7WDEJOUVGO2FZX5OONYPA5) |
| OpenZeppelin Ed25519 verifier | [`CAAVTMCBXEIBPR64EAASKFXERVPYFZA2JYP5A3BG6PESWEFUJX5IHKN4`](https://stellar.expert/explorer/testnet/contract/CAAVTMCBXEIBPR64EAASKFXERVPYFZA2JYP5A3BG6PESWEFUJX5IHKN4) |

**Three transactions that tell the story**, all signed by the same phone key:

| Transaction | What the network did |
| --- | --- |
| [`102218ed`](https://stellar.expert/explorer/testnet/tx/102218ed90737954a46d933fbc3f4f210b3da944879280986725afbc9a8afc49) | Pay Kevin, a new payee, during the hold: **refused**, `PayeeStillHolding` (4150) |
| [`5b165775`](https://stellar.expert/explorer/testnet/tx/5b165775ce0b0c5102bbe3ba8db48a42396cac70ebde2b3d69708b7c8e38180f) | The phone key tries to approve Kevin itself: **refused** |
| [`2231a46b`](https://stellar.expert/explorer/testnet/tx/2231a46b34de87e97881b3892db6caada20840e1eea460a7468d7f62ac498791) | The same payment to Kevin, after the hold: **accepted** |

A refused call is normally never sent. Dialtone submits it anyway, so the refusal is a **failed transaction on the ledger**. All 24 steps of the recorded run, 13 of them refusals, are in [`docs/PROOF.md`](docs/PROOF.md). To check the record against the network (no keys, about 10 seconds):

```sh
pnpm i && pnpm verify
```

### What is real, and what is a stand-in

| | |
| --- | --- |
| **Real** | The contracts, the accounts, every payment on Stellar testnet and the refusals shown as failed transactions. The signatures, the cap, the hold |
| **No phone line** | The web page is the phone. The command line types the caller's words |
| **Speech** | Typed by default. The microphone button uses your browser's own speech recognition, which may send audio to the browser's maker. We never tested it with a real microphone |
| **Understanding** | A fixed English grammar, not a language model |
| **PIN** | Fixed at `2468` and checked in the page or script. It stops mistakes, not thieves |
| **Payee codes** | A real directory service does not exist: the six-digit code is made and kept in your own browser or process |
| **People** | Mama, Kevin and Eve are random testnet keys made for each run |
| **Money** | Test XLM, not a stablecoin |
| **Hold** | About 1 minute (command line) or 2 minutes (web) so you can watch it. A family would pick about a day, which the guardian page offers |
| **Guardian** | A plain key held by the script or the browser. A passkey is optional, and was tested only with Chrome's virtual authenticator |
| **Alerts** | The watch page rings only while it is open. No push notifications. Tried between two Chrome windows, not two devices |

## 📊 Engineering Rigor

| Measure | Result | How to check |
| --- | --- | --- |
| Contract tests | 52 passed, 26 December 2026 (UTC); format check and Clippy clean, warnings denied | [`evidence/cargo-test.txt`](evidence/cargo-test.txt) (the tests), `cargo test`, `cargo clippy --all-targets -- -D warnings` |
| TypeScript tests | 105 passed, 0 failed | `pnpm test` |
| Recorded proof | 24 of 24 transactions match the record | `pnpm verify` |
| Attack run | 9 refusals as failed transactions; 31 calls simulated with the phone key, 29 refused | `pnpm attack` |
| Full story in Chrome, live site | 24 transactions at 1440 px and at 375 px, clean console | [`evidence/web-1440.json`](evidence/web-1440.json), [`web-375.json`](evidence/web-375.json) |
| Terminal runs of 26 December (UTC) | [`demo`](evidence/demo-run.txt): 4 cleared, 5 refused, 127 s. [`attack`](evidence/attack-run.txt): about 100 s | `pnpm demo`, `pnpm attack` |
| Fresh clone, empty home | install 8 s, `pnpm demo` 128 s then 129 s, `pnpm attack` 98 s (27 December) | [`evidence/fresh-clone.json`](evidence/fresh-clone.json), Apple Silicon, Node 22.22 |
| Lifetime on testnet | Our two contracts and the OpenZeppelin code they sit beside, extended on 27 December to ledger 9,572,766 (about 179 days). A testnet reset would still erase them | [the transaction](https://stellar.expert/explorer/testnet/tx/2baaef820967d1b912af31ec78fc0919cca37d5d2d4ef762ab1aa9da54b3a28b), `pnpm extend` |

### Attacks defeated

| Control | Why it matters | Test |
| --- | --- | --- |
| New payee is held | The core promise | [`test.rs:308`](contracts/payee-cooloff/src/test.rs#L308) |
| Unlisted address refused | A thief cannot skip the list | [`test.rs:365`](contracts/payee-cooloff/src/test.rs#L365) |
| Daily cap | Even a known payee can be sent no more than the cap in any one day | [`test.rs:352`](contracts/payee-cooloff/src/test.rs#L352) |
| Cancel outlasts the hold | Waiting does not revive a cancelled payee | [`test.rs:324`](contracts/payee-cooloff/src/test.rs#L324) |
| No token allowance | The thief cannot take an allowance and pull the money later | [`test.rs:377`](contracts/payee-cooloff/src/test.rs#L377) |
| Phone key is not the guardian | It cannot approve, cancel or change the hold | [`test.rs:393`](contracts/payee-cooloff/src/test.rs#L393) |
| Phone key cannot change the account | It cannot make itself an owner or remove the policy | [`test.rs:437`](contracts/payee-cooloff/src/test.rs#L437) |
| Unsigned calls refused | OpenZeppelin's account hands an unsigned call to the rule's policies to decide. Ours refuses it | [`test.rs:461`](contracts/payee-cooloff/src/test.rs#L461) |
| Muxed (aliased) address refused | One payee cannot reappear under a name the guardian never saw | [`test.rs:481`](contracts/payee-cooloff/src/test.rs#L481) |
| A broken registry means no | If the lookup fails, nothing is paid | [`test.rs:548`](contracts/payee-cooloff/src/test.rs#L548) |
| Leaving approval mode restarts holds | Names the guardian ignored do not all become payable at once | [`test.rs:212`](contracts/payee-registry/src/test.rs#L212) |

A property test also runs random histories of the registry against a simple model ([`test.rs:561`](contracts/payee-registry/src/test.rs#L561)).

### Honest limits (10)

1. **The hold buys time; someone has to use it.** A payee nobody cancels becomes payable when the hold ends, up to the cap, window after window. In approval mode nobody becomes payable without the guardian.
2. **A thief with the phone key can still pay people on the list**, up to the cap.
3. **The phone key can fill the waiting list** (8 slots in the demo) with junk names. With a timed hold this blocks new ones until those holds end; the key can then fill the list again, and the earlier junk names become payable unless cancelled. In approval mode it blocks until the guardian approves or cancels them. It can also race the guardian: a request that lands just before a cancel used to make that cancel fail. The app now leaves room for that and tries again (`node scripts/race.ts` plays it on testnet), but another client has to do the same.
4. **Cancelling is not forever.** After a cooldown (about 42 minutes in the demo) the key can ask for the same address again, and the hold starts over.
5. **In the web demo, the guardian's key and the phone's key sit in the same browser** until the guardian switches to a passkey. There is no recovery if that passkey is lost.
6. **The guardian has to look.** The watch page must be open and switched on. There is no push alert. A payee whose hold has ended is no longer on the contract's waiting list, and the network keeps events for about a week: a guardian who looks later than that, in a browser that never saw the name, cannot find it from this app.
7. **No real phone, device passkey, microphone, Safari or Firefox has been tried.**
8. **The public RPC forgets error details after about 7 days.** The ledger still shows that a transaction failed; the error names for the recorded run are in [the record](evidence/testnet-proof.json), and the raw events in [a second file](evidence/testnet-diagnostics.json).
9. **Not audited, testnet only, no real users.** A testnet reset would erase the deployment.
10. **Holding payments to new payees is not our invention.** What we built is that rule as a Stellar account policy, with a voice front end and a guardian.

## 🚀 How to run

### Prerequisites

Node 22.18 or later and pnpm 10. No keys, no wallet, no `.env`. Rust is only needed for `cargo test`.

### In the browser, with nothing to install

[![Open in GitHub Codespaces](https://github.com/codespaces/badge.svg)](https://codespaces.new/edycutjong/dialtone?quickstart=1)

It is set up to open a codespace with Node 22 and Rust and install the packages; then run `pnpm demo` in its terminal. It has not been tried yet.

### Installation

```sh
git clone https://github.com/edycutjong/dialtone.git && cd dialtone
pnpm i && pnpm demo      # the whole story on testnet, about 2 minutes
pnpm attack              # you get the phone key and try to steal, under 2 minutes
```

`pnpm attack GABC…` uses your own testnet address as the thief. [`DEMO.md`](DEMO.md) shows what to look for. If the network is slow and the hold ends early, run `pnpm demo --hold 24`.

## 🧪 Testing & CI

```sh
pnpm test                # 105 TypeScript tests, offline
pnpm lint && pnpm typecheck
cargo test               # contract tests; the pinned toolchain installs itself through rustup
pnpm verify              # recorded transactions against testnet
pnpm web                 # the web app, locally
scripts/verify_fresh_clone.sh   # clone, install, test, demo twice, attack
```

Every push to `main` goes through [six stages](.github/workflows/ci.yml). A stage starts only when the ones before it pass:

| Stage | What has to pass |
| --- | --- |
| 1 · Quality | Lint, types and the TypeScript tests; Rust format check, Clippy with warnings denied, and the contract tests |
| 2 · Security (beside stage 1) | A secret scan over the whole history, the WASM checksums, a dependency audit |
| 3 · Build | The production build, and a size limit on its scripts |
| 4 · End to end | The full story in Chrome, with real transactions on Stellar testnet, and a clean console |
| 5 · Performance (beside stage 4) | Lighthouse on four pages: accessibility at 95 or more is required, the other scores only warn |
| 6 · Deploy and release | Deploys to Vercel, checks that the live site serves this build, runs `pnpm verify`, then tags a version |

Versions come from the commit messages: `fix:` raises the last number, `feat:` the middle one ([`next-version.sh`](scripts/next-version.sh)). [CodeQL](.github/workflows/codeql.yml) reads the TypeScript, the Rust and the workflows. Security reports: [`SECURITY.md`](SECURITY.md).

To rebuild the contract binaries, see [`contracts/wasm/README.md`](contracts/wasm/README.md).

## 📁 Project Structure

```text
contracts/      payee-registry, payee-cooloff, the interface between them, compiled WASM
packages/core/  voice (grammar, read-back, PIN) and chain (accounts, signing, events)
apps/web/       the site: phone, guardian, watch and thief pages; browser end-to-end scripts
scripts/        demo, attack, verify, prove, deploy, extend
deployments/    testnet contract IDs and hashes
docs/           PROOF.md and the architecture picture
evidence/       recorded runs
```

## 🗺️ Roadmap

- [x] New-payee hold as a smart account policy, on testnet
- [x] Browser phone, guardian page with passkey, thief page
- [ ] A real phone line
- [ ] Push alerts to the guardian
- [ ] A stablecoin instead of XLM
- [ ] A security review, then a try with a real family

## 📽️ Demo Materials

- Film, 2 min 20 s, with captions: [youtu.be/hQxraBlFn3k](https://youtu.be/hQxraBlFn3k). Sped-up waits are labelled, and the narrator is an AI voice
- Live: [dialtone.edycu.dev](https://dialtone.edycu.dev)
- Script for judges: [`DEMO.md`](DEMO.md)
- Every recorded transaction: [`docs/PROOF.md`](docs/PROOF.md)

## 📄 License

[Apache-2.0](LICENSE). OpenZeppelin's contracts in `contracts/wasm/openzeppelin` are [MIT](contracts/wasm/openzeppelin/LICENSE).

## 🙏 Acknowledgments

[OpenZeppelin stellar-contracts](https://github.com/OpenZeppelin/stellar-contracts) for the smart account and spending limit, and the Stellar [Smart Account Kit](https://github.com/stellar/smart-account-kit). Fonts: Young Serif, Atkinson Hyperlegible and Courier Prime (SIL OFL).
