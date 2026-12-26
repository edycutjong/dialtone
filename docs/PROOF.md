# Proof on testnet

Written by `pnpm prove` from the run of 2026-12-26 13:46 UTC. The same data is in
[`evidence/testnet-proof.json`](../evidence/testnet-proof.json).

**Every refusal below is a real failed transaction on the ledger**, not a simulation: 12 refused,
9 accepted. Check them all with:

```sh
pnpm i && pnpm verify
```

## Contracts

| Contract | Testnet address |
|---|---|
| `payee-registry` | [`CDUOAJ45ROX3ZHL6MXDIOKWKTKDFJYQVZFG4QZXFM4A2QK4I4VWVSLE6`](https://stellar.expert/explorer/testnet/contract/CDUOAJ45ROX3ZHL6MXDIOKWKTKDFJYQVZFG4QZXFM4A2QK4I4VWVSLE6) |
| `payee-cooloff` | [`CA4ZO7ZS6IBU3TFJKTS52QBU7XGNXXBKUB2JZDBUB4E7IBR6YQEKEF4R`](https://stellar.expert/explorer/testnet/contract/CA4ZO7ZS6IBU3TFJKTS52QBU7XGNXXBKUB2JZDBUB4E7IBR6YQEKEF4R) |
| OpenZeppelin spending limit v0.8.0 | [`CC3CEYQAP6NPNFIYSWL5MVZRCPJZGWX4XO7WDEJOUVGO2FZX5OONYPA5`](https://stellar.expert/explorer/testnet/contract/CC3CEYQAP6NPNFIYSWL5MVZRCPJZGWX4XO7WDEJOUVGO2FZX5OONYPA5) |
| OpenZeppelin Ed25519 verifier | [`CAAVTMCBXEIBPR64EAASKFXERVPYFZA2JYP5A3BG6PESWEFUJX5IHKN4`](https://stellar.expert/explorer/testnet/contract/CAAVTMCBXEIBPR64EAASKFXERVPYFZA2JYP5A3BG6PESWEFUJX5IHKN4) |

The accounts run OpenZeppelin's smart account v0.8.0, unchanged (WASM `c514d35e…`).

## Account 1: timed hold

[`CBRJMZEXUQWBVCCHQMKWRAGFJEXGCGVNM3TEXMC4HUGJ37HWEL65GWRM`](https://stellar.expert/explorer/testnet/contract/CBRJMZEXUQWBVCCHQMKWRAGFJEXGCGVNM3TEXMC4HUGJ37HWEL65GWRM)

A new payee waits 24 ledgers. That is about two minutes, short enough to watch; a real account
would use about a day. The cap is 20 XLM a day.

| # | What | Signed by | Result | Ledger | Transaction |
|---|---|---|---|---|---|
| 1 | Pay Mama 5 XLM | phone key | accepted | 6453832 | [`405a7a96`](https://stellar.expert/explorer/testnet/tx/405a7a96e17dd66ec3d5e7e20e23792bb98fa55cb714ab1b8a628f7a297f6db0) |
| 2 | Pay Mama 16 XLM more (cap: 20 XLM) | phone key | **refused**: `SpendingLimitExceeded` (3221) by OpenZeppelin spending limit | 6453833 | [`a9767718`](https://stellar.expert/explorer/testnet/tx/a9767718e7dbd36a905f220b1ddb2a5597fdf6e52e0515d26d6f48d0860c4654) |
| 3 | Pay a stranger 1 XLM | phone key | **refused**: `PayeeNotActive` (4152) by payee-cooloff | 6453834 | [`31699302`](https://stellar.expert/explorer/testnet/tx/31699302465fc92fa8e7d4bd91fe9f9292c43031bf5de7554e91c9e7b97a9b91) |
| 4 | Ask for a new payee: Kevin | phone key | accepted | 6453836 | [`50bf684c`](https://stellar.expert/explorer/testnet/tx/50bf684c6f3c187e7ca1c237444ee207c0626b4150932c7ea7d1c2af6d00fea1) |
| 5 | Pay Kevin 1 XLM during the hold (ends at ledger 6453860) | phone key | **refused**: `PayeeStillHolding` (4150) by payee-cooloff | 6453837 | [`235847e6`](https://stellar.expert/explorer/testnet/tx/235847e6874f6a298b923ebcec369958a33a468552e467f1f30e053a64f20d09) |
| 6 | Ask for a new payee: Eve | phone key | accepted | 6453838 | [`0b7a1c8a`](https://stellar.expert/explorer/testnet/tx/0b7a1c8ad41a54a5bb17715f228a1330f89f3118376fb63f7876f3e7c17c45b8) |
| 7 | Cancel Eve | guardian | accepted | 6453839 | [`5fbd48d7`](https://stellar.expert/explorer/testnet/tx/5fbd48d7cd7889840bc6779db5b318f703ed237b5920ef005dfa4fe1acc1415d) |
| 8 | Approve Kevin with the phone key | phone key | **refused**: `NotWhitelistedCall` (4153) by payee-cooloff | 6453840 | [`c069cb65`](https://stellar.expert/explorer/testnet/tx/c069cb653cdb302f4a192f0e95cd11c380aa1d8c124f74ec129a91cdc2c40bfa) |
| 9 | Give a stranger an allowance instead | phone key | **refused**: `NotWhitelistedCall` (4153) by payee-cooloff | 6453841 | [`65ea7e7f`](https://stellar.expert/explorer/testnet/tx/65ea7e7f9365ffa2173ee2f60746d94c23f62355a389c41f4ff0c32ae2ccab6e) |
| 10 | Remove the phone key's payment rule | phone key | **refused**: `UnvalidatedContext` (3002) by smart account | 6453842 | [`666954d2`](https://stellar.expert/explorer/testnet/tx/666954d2b24b328ddbf55fc32e212ce36728d1ce8c9145471a1ca01a43fb39f6) |
| 11 | Ask for a payee with no signature at all | nobody | **refused**: `NoSigner` (4155) by payee-cooloff | 6453843 | [`8ddc7130`](https://stellar.expert/explorer/testnet/tx/8ddc7130b90a5b4fff9825ee1c4ea943a3d2bebec4c19317ccfc8c1e3606ed76) |
| 12 | Pay Mama 1 XLM with a different key | another key | **refused**: `UnauthorizedSigner` (3016) by smart account | 6453844 | [`d3558f6d`](https://stellar.expert/explorer/testnet/tx/d3558f6d0186f3d3255502dc69cf786739f297241fa7944d8c1daf38209ed307) |
| 13 | Pay Kevin 1 XLM after the hold | phone key | accepted | 6453861 | [`37ba9981`](https://stellar.expert/explorer/testnet/tx/37ba9981469982dbeebbef27bcf92cb014c2022ae6afc548c54f414f28e4c032) |
| 14 | Pay Eve 1 XLM after her hold would have ended | phone key | **refused**: `PayeeNotActive` (4152) by payee-cooloff | 6453864 | [`5a1ffebf`](https://stellar.expert/explorer/testnet/tx/5a1ffebf8c98ffe29dfc4998b6af6a26a6a5f4f8adba9a90b0f4eeb1fbda01be) |
| 15 | Ask for Eve again | phone key | **refused**: `InCooldown` (4107) by payee-registry | 6453865 | [`960a2993`](https://stellar.expert/explorer/testnet/tx/960a2993368eb3b55cecffe7e3cda2b50c87db31f0a895d116b320153a58e97f) |

What each person had, before and after:

| | Before | After |
|---|---|---|
| Mama | 2 XLM | 7 XLM |
| Kevin | 2 XLM | 3 XLM |
| Eve | 2 XLM | 2 XLM |
| A stranger | 2 XLM | 2 XLM |

## Account 2: approval mode

[`CB5C2CWYEOOEMEGQY2HK5NN2EEO27CFUFLCLM4Z67ZOPXZ6CYZA2APVD`](https://stellar.expert/explorer/testnet/contract/CB5C2CWYEOOEMEGQY2HK5NN2EEO27CFUFLCLM4Z67ZOPXZ6CYZA2APVD)

Here time releases nobody. Only the guardian does.

| # | What | Signed by | Result | Ledger | Transaction |
|---|---|---|---|---|---|
| 1 | Pay Mama 5 XLM | phone key | accepted | 6453832 | [`de8926e4`](https://stellar.expert/explorer/testnet/tx/de8926e48d7ca6a34577957a6ca887e52b5cda9cb8b83d364fbd13a67b42c638) |
| 2 | Ask for a new payee: Kevin | phone key | accepted | 6453833 | [`202adebc`](https://stellar.expert/explorer/testnet/tx/202adebc5fad20214728ec757207641a2fab61f784d0d2e0ac1b10b635b0ee57) |
| 3 | Pay Kevin 1 XLM before approval | phone key | **refused**: `PayeeAwaitingApproval` (4151) by payee-cooloff | 6453834 | [`8b0c6835`](https://stellar.expert/explorer/testnet/tx/8b0c6835f8504d8642f67d00f288e6063c0211702c8d72afc3054fc34e08c2b7) |
| 4 | Pay Kevin 1 XLM after the hold, still not approved | phone key | **refused**: `PayeeAwaitingApproval` (4151) by payee-cooloff | 6453858 | [`5485d4b4`](https://stellar.expert/explorer/testnet/tx/5485d4b4cd3cb1bba626120b95ddb6d72dbfa939c40cb4a2f022ec7340dfa96f) |
| 5 | Approve Kevin | guardian | accepted | 6453859 | [`4fdd5893`](https://stellar.expert/explorer/testnet/tx/4fdd5893057dcd173ce916056335cdaebb696bc48d5f163f49aba716563723ca) |
| 6 | Pay Kevin 1 XLM | phone key | accepted | 6453860 | [`d6697f10`](https://stellar.expert/explorer/testnet/tx/d6697f109a94406305a31376d40da8845514ff2599f445d537c45021a654e76d) |

## How a refusal gets on the ledger

A wallet simulates a call first, and simulation stops a refused one, so nothing is sent. To put the refusal on
the ledger, the script signs the call, takes the resource list from an allowed call under the same rule, and
submits without a passing simulation. The transaction fails and pays its fee. `Chain.attempt` in
[`packages/core/src/chain/chain.ts`](../packages/core/src/chain/chain.ts) does this, and throws if the ledger's
error differs from the simulated one.

The network itself reports any refusal by an account as `Error(Auth, InvalidAction)`. The named error is in the
transaction's diagnostic events:

```sh
stellar tx fetch events --network testnet --hash 235847e6874f6a298b923ebcec369958a33a468552e467f1f30e053a64f20d09
```

## What this does not show

- The guardian here is a throwaway Ed25519 key, not a passkey.
- The keys and accounts were made for this run, on one machine. Nobody outside the project took part.
- Testnet only. The contracts have not been audited.
- Testnet's public RPC keeps diagnostic events for about a week. After that, `pnpm verify` can still
  confirm that each transaction succeeded or failed, but not the error name. `pnpm prove` makes a new set.

## Setup transactions

| Account | What | Ledger | Transaction |
|---|---|---|---|
| | Upload and deploy `payee-registry` | 6453810 | [`b678d2cf`](https://stellar.expert/explorer/testnet/tx/b678d2cf25d11994634f865c0afdf9ceed4204b50aba05749ef83b75297b16a4) [`10112f3f`](https://stellar.expert/explorer/testnet/tx/10112f3faa152c23b711a18e3032e1f2c0f86b3b0f860add91e53b1d66746908) |
| | Upload and deploy `payee-cooloff` | 6453812 | [`c342761c`](https://stellar.expert/explorer/testnet/tx/c342761cfc1c8ae2513519cadbb8702de3e518642b2e8f828f10acd1d6cc15fa) [`f362dbf4`](https://stellar.expert/explorer/testnet/tx/f362dbf451b898b5fcaf6b53899a7f1a77485ad07b0c9d10b1fd7bdc2c600177) |
| timed hold | open the account | 6453826 | [`4456f629`](https://stellar.expert/explorer/testnet/tx/4456f629e1530816317f3c4c506ae16d04179ba4f48ed9a053af811fd116f381) |
| approval mode | open the account | 6453826 | [`c6bf9a43`](https://stellar.expert/explorer/testnet/tx/c6bf9a437c05894e7c763724018ce5ab9f298d765bdf477afbed555a97aa7a15) |
| timed hold | create the payee book | 6453827 | [`8bdf5519`](https://stellar.expert/explorer/testnet/tx/8bdf5519b08637b047e74e1bd03b969a4b4f2c098e4d6b302bd95753ff9f6b64) |
| approval mode | create the payee book | 6453827 | [`11339043`](https://stellar.expert/explorer/testnet/tx/113390431f89b15bb193f04db60474747c085b774c24d469edd986e89a035645) |
| timed hold | add a known payee | 6453828 | [`7def92be`](https://stellar.expert/explorer/testnet/tx/7def92be5a12ff16c4861c175a128c8659c6c80286cbfdbb932df55d3f48048c) |
| approval mode | add a known payee | 6453828 | [`2e4b5f12`](https://stellar.expert/explorer/testnet/tx/2e4b5f12e19482a73a3a19a0070dc176a3e17584b3dd621eaa31415cf3b7f7fa) |
| timed hold | let the phone key pay | 6453829 | [`478a27f9`](https://stellar.expert/explorer/testnet/tx/478a27f919e07dc08011ec215f8b889e778c2133efd4392526ca9882b687c794) |
| approval mode | let the phone key pay | 6453829 | [`339975f0`](https://stellar.expert/explorer/testnet/tx/339975f05b1d658a57d90f1ba13127fcf7b6ef698f368b80d683e3c8d1a55cf0) |
| timed hold | let the phone key propose | 6453830 | [`9c0b79be`](https://stellar.expert/explorer/testnet/tx/9c0b79be5371ad2158b24f4c7c047a9e733d41156ee23525961d285063bfc4a1) |
| approval mode | let the phone key propose | 6453830 | [`455dd9bf`](https://stellar.expert/explorer/testnet/tx/455dd9bf19b7442dcdff46d373422636350764a60e49f152bad677e5d315f92c) |
| timed hold | put 100 test XLM in | 6453831 | [`6a5ca06b`](https://stellar.expert/explorer/testnet/tx/6a5ca06b33e6fb0668a5a664cabc05611eb35a55808cdfb23387435400f15c04) |
| approval mode | put 100 test XLM in | 6453831 | [`44bd9467`](https://stellar.expert/explorer/testnet/tx/44bd9467d7bd54c27cde6b0fa8df851cfd8132168999a0bd0a670f101a8ec1de) |
