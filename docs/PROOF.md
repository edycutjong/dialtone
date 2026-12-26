# Proof on testnet

**The threat:** someone has stolen the key that a phone line pays with. They can sign anything it can sign.

**What the contracts promise:** that key cannot pay a new payee until the hold has passed. It cannot pay one who was
cancelled or never asked for, spend past the cap, or act as the guardian.

## Start here

1. [`9eefb270`](https://stellar.expert/explorer/testnet/tx/9eefb270cb090646f654d5a85d2ee9b115813db4bd1c48ec832f84ab2b3250bf): the key tries to pay Kevin, a new payee, during the hold. **Refused.**
2. [`9728ba40`](https://stellar.expert/explorer/testnet/tx/9728ba40334b4bc908dc32d3b3ae1f7dd651bfa0566118c6b222e9bbc451b83d): the key tries to approve Kevin itself. **Refused.**
3. [`fcac07d1`](https://stellar.expert/explorer/testnet/tx/fcac07d175de3de35269249bb81bc858cfa790f12e1f5ec9bff9964b7d954654): the same payment to Kevin, after the hold. **Accepted.**

All 13 refusals on this page are failed transactions on the ledger, not simulations. The explorer shows that
they failed. To check why, and that each one did what this page says, run:

```sh
pnpm i && pnpm verify
```

It needs Node 22.18 or later, pnpm, and no keys. It fetches every transaction in the two account tables below and
compares its contract, function, arguments, account, rule, signers, ledger and error with
[the record](../evidence/testnet-proof.json).

## Contracts

| Contract | Testnet address |
| --- | --- |
| `payee-registry` | [`CCRAE3DO4CJUDNNRKRK2Q5Q6SJFQZ5EIOG6E64VB6A624OJXJV2XDB3X`](https://stellar.expert/explorer/testnet/contract/CCRAE3DO4CJUDNNRKRK2Q5Q6SJFQZ5EIOG6E64VB6A624OJXJV2XDB3X) |
| `payee-cooloff` | [`CBJKQXGZCNV65N6UQDWDRRAS23JSZEPGYRA4732KBZ4GJNJLPVFKFZ4M`](https://stellar.expert/explorer/testnet/contract/CBJKQXGZCNV65N6UQDWDRRAS23JSZEPGYRA4732KBZ4GJNJLPVFKFZ4M) |
| OpenZeppelin spending limit v0.8.0 | [`CC3CEYQAP6NPNFIYSWL5MVZRCPJZGWX4XO7WDEJOUVGO2FZX5OONYPA5`](https://stellar.expert/explorer/testnet/contract/CC3CEYQAP6NPNFIYSWL5MVZRCPJZGWX4XO7WDEJOUVGO2FZX5OONYPA5) |
| OpenZeppelin Ed25519 verifier | [`CAAVTMCBXEIBPR64EAASKFXERVPYFZA2JYP5A3BG6PESWEFUJX5IHKN4`](https://stellar.expert/explorer/testnet/contract/CAAVTMCBXEIBPR64EAASKFXERVPYFZA2JYP5A3BG6PESWEFUJX5IHKN4) |

The accounts run OpenZeppelin's smart account v0.8.0, unchanged (WASM `c514d35e…`).

## Account 1: timed hold

[`CAI436HCQDC6YUQ3RPSKVOU7JYXVQRNSIN2AJ5W6BAM365YGBPX7OAO7`](https://stellar.expert/explorer/testnet/contract/CAI436HCQDC6YUQ3RPSKVOU7JYXVQRNSIN2AJ5W6BAM365YGBPX7OAO7)

A new payee waits 24 ledgers. That is about two minutes, short enough to watch. A family would set about a
day. The cap is 20 XLM a day.

| # | What | Signed by | Result | Ledger | Transaction |
| --- | --- | --- | --- | --- | --- |
| 1 | Pay Mama 5 XLM | phone key | accepted | 6454009 | [`bea9a8f6`](https://stellar.expert/explorer/testnet/tx/bea9a8f648c674f3dc247da50b3761092db7663b9faa357d01ad8f3cea0f4289) |
| 2 | Pay Mama 16 XLM more (cap: 20 XLM) | phone key | **refused**: `SpendingLimitExceeded` (3221) by OpenZeppelin's spending limit | 6454010 | [`78f105b4`](https://stellar.expert/explorer/testnet/tx/78f105b477892d556ed214d49d8620e04b0c50405f891895a4622533878d5513) |
| 3 | Pay a stranger 1 XLM | phone key | **refused**: `PayeeNotActive` (4152) by `payee-cooloff` | 6454011 | [`add9a436`](https://stellar.expert/explorer/testnet/tx/add9a4368019fc0c3c2bf92fc8e11b71fbc17f90e8f17bb807cfd9ad26f6f847) |
| 4 | Ask for a new payee: Kevin | phone key | accepted | 6454012 | [`2bd8891f`](https://stellar.expert/explorer/testnet/tx/2bd8891f5a68516a7439bfd81f497d605821c15f4dfaafc6deb18147a380f9c8) |
| 5 | Pay Kevin 1 XLM during the hold (ends at ledger 6454036) | phone key | **refused**: `PayeeStillHolding` (4150) by `payee-cooloff` | 6454013 | [`9eefb270`](https://stellar.expert/explorer/testnet/tx/9eefb270cb090646f654d5a85d2ee9b115813db4bd1c48ec832f84ab2b3250bf) |
| 6 | Ask for a new payee: Eve | phone key | accepted | 6454014 | [`d0da0f7b`](https://stellar.expert/explorer/testnet/tx/d0da0f7b94d22174228b7a3f737f62b53abe3007724e6ac0c8c9db893ad9f52c) |
| 7 | Cancel Eve | guardian | accepted | 6454015 | [`d33c14e0`](https://stellar.expert/explorer/testnet/tx/d33c14e0a22daf09abbe06e83523c9af129e6b1bedd56744ac29e71bdc51b669) |
| 8 | Approve Kevin with the phone key | phone key | **refused**: `NotWhitelistedCall` (4153) by `payee-cooloff` | 6454016 | [`9728ba40`](https://stellar.expert/explorer/testnet/tx/9728ba40334b4bc908dc32d3b3ae1f7dd651bfa0566118c6b222e9bbc451b83d) |
| 9 | Give a stranger an allowance instead | phone key | **refused**: `NotWhitelistedCall` (4153) by `payee-cooloff` | 6454017 | [`d4c0d021`](https://stellar.expert/explorer/testnet/tx/d4c0d021840221111d93dcb8f0afb6cf1082b45d078c40ed6b83a5410ffd493a) |
| 10 | Remove the phone key's payment rule | phone key | **refused**: `UnvalidatedContext` (3002) by the smart account | 6454018 | [`935b555c`](https://stellar.expert/explorer/testnet/tx/935b555ca4cfafb8008096fe6cbb79715191a3b812e22b6587e308a9c973f1eb) |
| 11 | Ask for a payee with no signature at all | nobody | **refused**: `NoSigner` (4155) by `payee-cooloff` | 6454019 | [`24f68cbb`](https://stellar.expert/explorer/testnet/tx/24f68cbbcce12ed7855763bfa8a21e109c873327bc2d566405ab7ee51e3dde60) |
| 12 | Pay Mama 1 XLM with a different key | another key | **refused**: `UnauthorizedSigner` (3016) by the smart account | 6454020 | [`6a937990`](https://stellar.expert/explorer/testnet/tx/6a93799053682b7875ef818452f3c01941027323bcf155c01db60baa737d3b0d) |
| 13 | Pay Kevin 1 XLM after the hold | phone key | accepted | 6454037 | [`fcac07d1`](https://stellar.expert/explorer/testnet/tx/fcac07d175de3de35269249bb81bc858cfa790f12e1f5ec9bff9964b7d954654) |
| 14 | Pay Eve 1 XLM after her hold would have ended | phone key | **refused**: `PayeeNotActive` (4152) by `payee-cooloff` | 6454040 | [`370b98d3`](https://stellar.expert/explorer/testnet/tx/370b98d3fe460027504f0bae09e3f8849c61ccfdf17280089be683e8ca5aea92) |
| 15 | Ask for Eve again | phone key | **refused**: `InCooldown` (4107) by `payee-registry` | 6454041 | [`84d8d8b7`](https://stellar.expert/explorer/testnet/tx/84d8d8b7b4f6a6c1f78637289d6733a867becce44421f6474d3eb54bd64799a7) |

What each person had, before and after:

|  | Before | After |
| --- | --- | --- |
| Mama | 2 XLM | 7 XLM |
| Kevin | 2 XLM | 3 XLM |
| Eve | 2 XLM | 2 XLM |
| A stranger | 2 XLM | 2 XLM |

## Account 2: approval mode

[`CA3JB4YXWOWCBORVSHNDVWJ7XAS7M4IWB2OLFBRWONZRCRJRP3PUTD2L`](https://stellar.expert/explorer/testnet/contract/CA3JB4YXWOWCBORVSHNDVWJ7XAS7M4IWB2OLFBRWONZRCRJRP3PUTD2L)

Here time releases nobody. Only the guardian does.

| # | What | Signed by | Result | Ledger | Transaction |
| --- | --- | --- | --- | --- | --- |
| 1 | Pay Mama 5 XLM | phone key | accepted | 6454009 | [`6bd7ab5f`](https://stellar.expert/explorer/testnet/tx/6bd7ab5f7a210448a29acf8a6fa523df8cadbc9959725f6e2c10e2a960936e16) |
| 2 | Ask for a new payee: Kevin | phone key | accepted | 6454010 | [`8e013780`](https://stellar.expert/explorer/testnet/tx/8e013780dd5f293ddb9f5618a6984331b798c9fbb8f43714fc836129e18aab03) |
| 3 | Ask for a new payee: Eve | phone key | accepted | 6454011 | [`97f167fd`](https://stellar.expert/explorer/testnet/tx/97f167fd0e47cc775e0f947bef54c8082ee18483a0664d467e4018a7773274c0) |
| 4 | Pay Kevin 1 XLM before approval | phone key | **refused**: `PayeeAwaitingApproval` (4151) by `payee-cooloff` | 6454012 | [`992f3114`](https://stellar.expert/explorer/testnet/tx/992f311485b77bd251e71a97e55289632162b6c881f225618adf3f3af62dd767) |
| 5 | Pay Kevin 1 XLM after the hold, still not approved | phone key | **refused**: `PayeeAwaitingApproval` (4151) by `payee-cooloff` | 6454036 | [`9db8b2d4`](https://stellar.expert/explorer/testnet/tx/9db8b2d4f8268d75702322fc7d3e71a11c41de03f72b0b1af93cf0bbc4c0ef4a) |
| 6 | Approve Kevin | guardian | accepted | 6454037 | [`7b4db9a1`](https://stellar.expert/explorer/testnet/tx/7b4db9a1a91d5b3412d01d8aa86f5a35e0d011363fde4e6bd6efdf1f7af16f0e) |
| 7 | Pay Kevin 1 XLM | phone key | accepted | 6454038 | [`a22cb0c1`](https://stellar.expert/explorer/testnet/tx/a22cb0c1d12498e9f3daec626f92b44fbeb5421b63504a2c78c120afab0d7c4d) |
| 8 | Switch approval mode off | guardian | accepted | 6454039 | [`f3dffd1a`](https://stellar.expert/explorer/testnet/tx/f3dffd1a783ea84841ef5ca566f625b088a4bb65c0ccbcd6882a4b3e9176af98) |
| 9 | Pay Eve 1 XLM: switching off started a new hold for her | phone key | **refused**: `PayeeStillHolding` (4150) by `payee-cooloff` | 6454040 | [`cc24cacb`](https://stellar.expert/explorer/testnet/tx/cc24cacbfdda8f4539d8450c3b301d08925579c75191540de76224423d7729bb) |

## How a refusal gets on the ledger

A wallet simulates a call before sending it, and simulation stops a refused one, so normally nothing is sent. To
put the refusal on the ledger, the script signs the call, takes the resource list from an allowed call under the
same rule, and submits it anyway. The transaction fails and pays its fee. `Chain.attempt` in
[`chain.ts`](../packages/core/src/chain/chain.ts) does this, and throws if the ledger's error differs from the
simulated one.

When an account refuses a call, the network's own error is only `Error(Auth, InvalidAction)`. The contract's error
is in the diagnostic events. With Stellar CLI 30:

```sh
stellar tx fetch events --network testnet --hash 9eefb270cb090646f654d5a85d2ee9b115813db4bd1c48ec832f84ab2b3250bf
```

Look for `"error":{"contract":4150}`, which is `PayeeStillHolding`.

## Limits

- **The hold buys time; the guardian has to use it.** A payee nobody cancels becomes payable when the hold ends,
  and a thief can then pay them up to the cap, window after window. In approval mode nobody becomes payable without
  the guardian.
- Nothing here tells the guardian that a payee is waiting. The registry emits an event for it.
- The guardian on this page is a throwaway Ed25519 key, not a passkey.
- Keys and accounts were made for this run, on one machine. Nobody outside the project took part.
- The contracts have not been audited. Everything here is on testnet with test XLM.
- The public RPC keeps diagnostic events for a week. After that the network still confirms every transaction and
  that it failed, but the name of the error comes from
  [our saved copy](../evidence/testnet-diagnostics.json). A testnet reset would erase the transactions
  themselves. `pnpm prove` makes a new set in about four minutes.

## Setup transactions

| Account | What | Ledger | Transaction |
| --- | --- | --- | --- |
|  | Upload `payee-registry` | 6453997 | [`4a2d9aef`](https://stellar.expert/explorer/testnet/tx/4a2d9aefc3dea31f62d46296258cd2daadc15c655d83207319ffde80c590a96f) |
|  | Deploy `payee-registry` | 6453998 | [`c0c05296`](https://stellar.expert/explorer/testnet/tx/c0c052965ad5d4198f685d472fc2015f321471573230a597655fdf7f2d616bef) |
|  | Upload `payee-cooloff` | 6453999 | [`7171ba6e`](https://stellar.expert/explorer/testnet/tx/7171ba6e0dcce579e7d0a1adc253834f9493aa41f654da07999923f1e2f134bf) |
|  | Deploy `payee-cooloff` | 6454000 | [`2e502b97`](https://stellar.expert/explorer/testnet/tx/2e502b974ecbc8d92db2e614aacf12ff0246aa192a19bbe2a6c9cb753999a822) |
| timed hold | open the account | 6454003 | [`fd969335`](https://stellar.expert/explorer/testnet/tx/fd969335ab49254c50b4ce8f3363be14bd38d5bbf4bb40e5211b1b02075e1906) |
| approval mode | open the account | 6454003 | [`1a940ed1`](https://stellar.expert/explorer/testnet/tx/1a940ed122de43b0bd8e937620cd244db6e58b8c61e47b7743278925efef4d3c) |
| approval mode | create the payee book | 6454004 | [`b9352e2e`](https://stellar.expert/explorer/testnet/tx/b9352e2e442bbeee761765b5b2bc2b9c368df637f7979cfdd2398b2204bcca7a) |
| timed hold | create the payee book | 6454004 | [`10c771d7`](https://stellar.expert/explorer/testnet/tx/10c771d74ef958376bffd65f4a64f06917b083bf4695b16c2b2a589c322a9346) |
| approval mode | add a known payee | 6454005 | [`44f1902d`](https://stellar.expert/explorer/testnet/tx/44f1902db4c1744d9fd0c07d9767f21fb77a9bb3d6382fd2d3bd77da4d3754f1) |
| timed hold | add a known payee | 6454005 | [`cdfe76c8`](https://stellar.expert/explorer/testnet/tx/cdfe76c881f354ac346f8127d24370282d2aeedaf85750a11e459cf97860cb7c) |
| timed hold | let the phone key pay | 6454006 | [`df97d660`](https://stellar.expert/explorer/testnet/tx/df97d6607d8f81554c3936dbb688766e85fa939c56e2bca14ce12fcda7bb049a) |
| approval mode | let the phone key pay | 6454006 | [`60ee224c`](https://stellar.expert/explorer/testnet/tx/60ee224ca57e882de78d42b964a13bad66e44fa5482a5d7e6390a1905aaedceb) |
| timed hold | let the phone key propose | 6454007 | [`bd96b431`](https://stellar.expert/explorer/testnet/tx/bd96b43103fd5628a7747652881593178a9547e751ec65fa93cce1f4f1732972) |
| approval mode | let the phone key propose | 6454007 | [`a6141bc4`](https://stellar.expert/explorer/testnet/tx/a6141bc4ea61c0debb4ed6f5f1d10459f2163843f0872eb8f754fcab3c599acc) |
| timed hold | put 100 test XLM in | 6454008 | [`c34012e7`](https://stellar.expert/explorer/testnet/tx/c34012e7cab0ef7d123244232db1f78fb14039c2b99caec9902dd9a1eed46dfe) |
| approval mode | put 100 test XLM in | 6454008 | [`f4e9426f`](https://stellar.expert/explorer/testnet/tx/f4e9426ff98fde5f8038f9c431cf758854a196ba68c51cd98565be5a1f5bc700) |
