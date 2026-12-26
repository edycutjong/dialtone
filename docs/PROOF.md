# Proof on testnet

Run on 2026-12-26. Written by `pnpm prove` from [the record](../evidence/testnet-proof.json) of that run.

**The threat:** someone has stolen the key that the phone pays with. They can sign anything it can sign.

**What the contracts promise:** that key cannot pay a new payee until the hold has passed. It cannot pay an address that
was never listed, spend past the cap, or act as the guardian. If the guardian cancels a payee, the key cannot pay them or
ask for them again until a cooldown has passed, and then the hold starts over.

## Start here

1. [`102218ed`](https://stellar.expert/explorer/testnet/tx/102218ed90737954a46d933fbc3f4f210b3da944879280986725afbc9a8afc49): the key tries to pay Kevin, a new payee, during the hold. **Refused.**
2. [`5b165775`](https://stellar.expert/explorer/testnet/tx/5b165775ce0b0c5102bbe3ba8db48a42396cac70ebde2b3d69708b7c8e38180f): the key tries to approve Kevin itself. **Refused.**
3. [`2231a46b`](https://stellar.expert/explorer/testnet/tx/2231a46b34de87e97881b3892db6caada20840e1eea460a7468d7f62ac498791): the same payment to Kevin, after the hold. **Accepted.**

All 13 refusals on this page are failed transactions on the ledger, not simulations. The explorer shows that
they failed. To check why, and that each one did what this page says, run:

```sh
pnpm i && pnpm verify
```

It needs Node 22.18 or later, pnpm, and no keys. It fetches every transaction in the two account tables below and
compares its contract, function, arguments, account, rule, signers, ledger and error with the record.

## Contracts

| Contract | Testnet address |
| --- | --- |
| `payee-registry` | [`CDXWI42EBXXKLIMZCQBHHY5YDETBJS3HBMCM3MQW3SIG3MKLLYBUIGQO`](https://stellar.expert/explorer/testnet/contract/CDXWI42EBXXKLIMZCQBHHY5YDETBJS3HBMCM3MQW3SIG3MKLLYBUIGQO) |
| `payee-cooloff` | [`CA7XQCWQZUH4NVDLDCEFIUBSKLNDWTDVSVDJWITUCFIEKRL5NSPQBEKQ`](https://stellar.expert/explorer/testnet/contract/CA7XQCWQZUH4NVDLDCEFIUBSKLNDWTDVSVDJWITUCFIEKRL5NSPQBEKQ) |
| OpenZeppelin spending limit v0.8.0 | [`CC3CEYQAP6NPNFIYSWL5MVZRCPJZGWX4XO7WDEJOUVGO2FZX5OONYPA5`](https://stellar.expert/explorer/testnet/contract/CC3CEYQAP6NPNFIYSWL5MVZRCPJZGWX4XO7WDEJOUVGO2FZX5OONYPA5) |
| OpenZeppelin Ed25519 verifier | [`CAAVTMCBXEIBPR64EAASKFXERVPYFZA2JYP5A3BG6PESWEFUJX5IHKN4`](https://stellar.expert/explorer/testnet/contract/CAAVTMCBXEIBPR64EAASKFXERVPYFZA2JYP5A3BG6PESWEFUJX5IHKN4) |

The accounts run OpenZeppelin's smart account v0.8.0, unchanged (WASM `c514d35e…`).

## Account 1: timed hold

[`CDTGBX7FUNF5ECS3D6K7IVAQSVMTX3DLNPETEQ5DAILJAAWFEHOTY5AG`](https://stellar.expert/explorer/testnet/contract/CDTGBX7FUNF5ECS3D6K7IVAQSVMTX3DLNPETEQ5DAILJAAWFEHOTY5AG)

A new payee waits 24 ledgers. That is about two minutes, short enough to watch. A family would set about a
day. The cap is 20 XLM a day. A cancelled payee cannot be asked for again for 500 ledgers, about
42 minutes.

| # | What | Signed by | Result | Ledger | Transaction |
| --- | --- | --- | --- | --- | --- |
| 1 | Pay Mama 5 XLM | phone key | accepted | 6454171 | [`483168d2`](https://stellar.expert/explorer/testnet/tx/483168d2baf5e026020009b67495a2e9147180e3d0fc774ffe117c963ec1ebd5) |
| 2 | Pay Mama 16 XLM more (cap: 20 XLM) | phone key | **refused**: `SpendingLimitExceeded` (3221) by OpenZeppelin's spending limit | 6454172 | [`fe5537fb`](https://stellar.expert/explorer/testnet/tx/fe5537fbff284bf2fd1998087f1cf369981b84974f901df7e88e976f60acbab9) |
| 3 | Pay a stranger 1 XLM | phone key | **refused**: `PayeeNotActive` (4152) by `payee-cooloff` | 6454173 | [`13d9ca93`](https://stellar.expert/explorer/testnet/tx/13d9ca935a5ad97285e1bbc9709c2b1665bd61b72ee2bf811a5f909e554c2fc1) |
| 4 | Ask for a new payee: Kevin | phone key | accepted | 6454174 | [`d1318240`](https://stellar.expert/explorer/testnet/tx/d1318240ed6466427b08f3a9c246961d865f20a5d6d1689a67b06208c39d7254) |
| 5 | Pay Kevin 1 XLM during the hold (ends at ledger 6454198) | phone key | **refused**: `PayeeStillHolding` (4150) by `payee-cooloff` | 6454175 | [`102218ed`](https://stellar.expert/explorer/testnet/tx/102218ed90737954a46d933fbc3f4f210b3da944879280986725afbc9a8afc49) |
| 6 | Ask for a new payee: Eve | phone key | accepted | 6454176 | [`e2bf5d05`](https://stellar.expert/explorer/testnet/tx/e2bf5d050903029171c8f6ff45e2996ed9de7ef59e7b3545802306390a167dcd) |
| 7 | Cancel Eve | guardian | accepted | 6454177 | [`d2adac45`](https://stellar.expert/explorer/testnet/tx/d2adac45750ff86e500a5522fcefdb608a15093b319a7a8e277eba62b3af6fdc) |
| 8 | Approve Kevin with the phone key | phone key | **refused**: `NotWhitelistedCall` (4153) by `payee-cooloff` | 6454178 | [`5b165775`](https://stellar.expert/explorer/testnet/tx/5b165775ce0b0c5102bbe3ba8db48a42396cac70ebde2b3d69708b7c8e38180f) |
| 9 | Give a stranger an allowance instead | phone key | **refused**: `NotWhitelistedCall` (4153) by `payee-cooloff` | 6454179 | [`4ce80e6a`](https://stellar.expert/explorer/testnet/tx/4ce80e6a43979c6904f7f09f61e6a1276674228a4fc0183efb4088cb7c15fdcd) |
| 10 | Remove the phone key's payment rule | phone key | **refused**: `UnvalidatedContext` (3002) by the smart account | 6454180 | [`76c5df17`](https://stellar.expert/explorer/testnet/tx/76c5df170f5e1cfb1c59758e9a66908a4c9229772fb5d6af87250ce6317a8747) |
| 11 | Ask for a payee with no signature at all | nobody | **refused**: `NoSigner` (4155) by `payee-cooloff` | 6454181 | [`825a10c3`](https://stellar.expert/explorer/testnet/tx/825a10c3034515f8f215c91f972122ab3cf73569974bb6987c8e782b3bbfa539) |
| 12 | Pay Mama 1 XLM with a different key | another key | **refused**: `UnauthorizedSigner` (3016) by the smart account | 6454182 | [`86131db0`](https://stellar.expert/explorer/testnet/tx/86131db0608a6c057c7f9bce8a973db82fcc46dfc587b4d18203bd6ab6bd7725) |
| 13 | Pay Kevin 1 XLM after the hold | phone key | accepted | 6454199 | [`2231a46b`](https://stellar.expert/explorer/testnet/tx/2231a46b34de87e97881b3892db6caada20840e1eea460a7468d7f62ac498791) |
| 14 | Pay Eve 1 XLM after her hold would have ended | phone key | **refused**: `PayeeNotActive` (4152) by `payee-cooloff` | 6454202 | [`9864cdd6`](https://stellar.expert/explorer/testnet/tx/9864cdd6cf1c1c48ce36125f1eb0a05b307fbb8241004648e57a8d9e43f75600) |
| 15 | Ask for Eve again | phone key | **refused**: `InCooldown` (4107) by `payee-registry` | 6454203 | [`f088e8af`](https://stellar.expert/explorer/testnet/tx/f088e8af4f47bcea7e0398aa5464f42a78a5283e701d2a4ed22ec5289e7faebe) |

What each person had, before and after:

|  | Before | After |
| --- | --- | --- |
| Mama | 2 XLM | 7 XLM |
| Kevin | 2 XLM | 3 XLM |
| Eve | 2 XLM | 2 XLM |
| A stranger | 2 XLM | 2 XLM |

## Account 2: approval mode

[`CBQCB2I6G2YQ6H4MRXPWFBLUGFUT6XBEATX2XE7QEVNLQPUDL436WWWA`](https://stellar.expert/explorer/testnet/contract/CBQCB2I6G2YQ6H4MRXPWFBLUGFUT6XBEATX2XE7QEVNLQPUDL436WWWA)

While approval mode is on, time releases nobody. Only the guardian does. The last two steps switch it off.

| # | What | Signed by | Result | Ledger | Transaction |
| --- | --- | --- | --- | --- | --- |
| 1 | Pay Mama 5 XLM | phone key | accepted | 6454171 | [`8e07e2ab`](https://stellar.expert/explorer/testnet/tx/8e07e2ab1af4ffe051950e73cff14ddeb104310e622bfc3c565ce2c3bf4193bf) |
| 2 | Ask for a new payee: Kevin | phone key | accepted | 6454172 | [`69333e61`](https://stellar.expert/explorer/testnet/tx/69333e61d2bfcd19ac14d90881751bf0fc4f4dce1ffc5e7105b5f218e6b6a58a) |
| 3 | Ask for a new payee: Eve | phone key | accepted | 6454173 | [`14504cbb`](https://stellar.expert/explorer/testnet/tx/14504cbb485af07cb776f7e0fa15df64ca0a64d192af27a47d7cb42aafe333c7) |
| 4 | Pay Kevin 1 XLM before approval | phone key | **refused**: `PayeeAwaitingApproval` (4151) by `payee-cooloff` | 6454174 | [`24f1e230`](https://stellar.expert/explorer/testnet/tx/24f1e23098236d61d53e908c4099baeeaf2c3af0305041959d675d3efe926f5d) |
| 5 | Pay Kevin 1 XLM after the hold, still not approved | phone key | **refused**: `PayeeAwaitingApproval` (4151) by `payee-cooloff` | 6454198 | [`e7be6565`](https://stellar.expert/explorer/testnet/tx/e7be65657e043410ace50fd459f0113ed42f903f99203919f784ad85f1b28080) |
| 6 | Approve Kevin | guardian | accepted | 6454199 | [`64fca1aa`](https://stellar.expert/explorer/testnet/tx/64fca1aa768f870baea898c2bbcb814f06e1321802af638e3543b66e03681987) |
| 7 | Pay Kevin 1 XLM | phone key | accepted | 6454200 | [`b5bee0b9`](https://stellar.expert/explorer/testnet/tx/b5bee0b9ddeab5a8da7e6b3005466de7f8dd2d61e3fa3ccd0a7d6a225b33b1b4) |
| 8 | Switch approval mode off | guardian | accepted | 6454201 | [`57295d15`](https://stellar.expert/explorer/testnet/tx/57295d15ab26408d5176c0e3c76b917ce17a705d75d266307b5e837af0927f65) |
| 9 | Pay Eve 1 XLM: switching off started a new hold for her | phone key | **refused**: `PayeeStillHolding` (4150) by `payee-cooloff` | 6454202 | [`a05c4741`](https://stellar.expert/explorer/testnet/tx/a05c47410231187056e9ccd0c23580fbf7d7a4a8c3da1647ca573399f0702687) |

## How a refusal gets on the ledger

A wallet simulates a call before sending it, and simulation stops a refused one, so normally nothing is sent. To
put the refusal on the ledger, the script signs the call, takes the resource list from an allowed call under the
same rule, and submits it anyway. The transaction fails and pays its fee. `Chain.attempt` in
[`chain.ts`](../packages/core/src/chain/chain.ts) does this, and throws if the ledger's error differs from the
simulated one.

When an account refuses a call, the network's own error is only `Error(Auth, InvalidAction)`. The contract's error
is in the diagnostic events. With Stellar CLI 30, in the week after the run:

```sh
stellar tx fetch events --network testnet --hash 102218ed90737954a46d933fbc3f4f210b3da944879280986725afbc9a8afc49
```

Look for `"error":{"contract":4150}`, which is `PayeeStillHolding`.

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

| Account | What | Ledger | Transaction |
| --- | --- | --- | --- |
|  | Upload `payee-registry` | 6454159 | [`836494f8`](https://stellar.expert/explorer/testnet/tx/836494f8405b618daea98b29976db5a96bdba6707de76798f865404886260bd8) |
|  | Deploy `payee-registry` | 6454160 | [`e8b06777`](https://stellar.expert/explorer/testnet/tx/e8b0677798d87ebb78943b7738c412f127f1bd4795c5759181b9f46e8799e509) |
|  | Upload `payee-cooloff` | 6454161 | [`d990501b`](https://stellar.expert/explorer/testnet/tx/d990501b30f75cb563c840b55b09526dfe45beb8743820cd1db89c4d081dab81) |
|  | Deploy `payee-cooloff` | 6454162 | [`ac5bc710`](https://stellar.expert/explorer/testnet/tx/ac5bc71084f11eb900efafcfca1f7d3d23d96aa9f148494a24c64268e764e5ab) |
| approval mode | open the account | 6454165 | [`88d4a262`](https://stellar.expert/explorer/testnet/tx/88d4a26224c52a5d8b96cb5e7bdacb8e0c051c96fabf13dcdbf03f8cae47d61c) |
| timed hold | open the account | 6454165 | [`ad4b14e7`](https://stellar.expert/explorer/testnet/tx/ad4b14e731d4c27c7463ac1d8385f6f5f37196e650f23aa91507aab3e5fdfaa0) |
| approval mode | create the payee book | 6454166 | [`65defccc`](https://stellar.expert/explorer/testnet/tx/65defcccff42d05f1d82c693a8321a4b169cd7563c079b1d7a35812cb1f78b42) |
| timed hold | create the payee book | 6454166 | [`5a3c5203`](https://stellar.expert/explorer/testnet/tx/5a3c5203be1bc5379ecccb2505795fc4859411288b3f87b5e4994f184667e1f1) |
| timed hold | add a known payee | 6454167 | [`25295854`](https://stellar.expert/explorer/testnet/tx/25295854af5be9ca8b9fd6a8a27413b17ae7fc5e9d7073920c5dcbb5ee6c2f29) |
| approval mode | add a known payee | 6454167 | [`2d9b01cf`](https://stellar.expert/explorer/testnet/tx/2d9b01cf3f9ab52ec8ca6409cc93c196c546a169f34e9a423d43776e6da7f512) |
| approval mode | let the phone key pay | 6454168 | [`733af7e8`](https://stellar.expert/explorer/testnet/tx/733af7e8f6fe840973bcd403a871f2721f33f6fa2375b555056e4de9123bcf28) |
| timed hold | let the phone key pay | 6454168 | [`7b3be2cd`](https://stellar.expert/explorer/testnet/tx/7b3be2cd267c4a1d4e0941436ba06b895d542b5622d93466f807d607c55cfd4d) |
| approval mode | let the phone key propose | 6454169 | [`228351fa`](https://stellar.expert/explorer/testnet/tx/228351fa6e5da81adc41197dc870d68ea51fa4066d06e7d2f7f5c062e956d32e) |
| timed hold | let the phone key propose | 6454169 | [`e33431c7`](https://stellar.expert/explorer/testnet/tx/e33431c730ac24b06f7c76ba44b127e8ffd11b953cf824829f2d4d158720d75d) |
| approval mode | put 100 test XLM in | 6454170 | [`97485181`](https://stellar.expert/explorer/testnet/tx/9748518128656574234ce89143a07c3af1c917158b7ef63dc994c3f9ae125610) |
| timed hold | put 100 test XLM in | 6454170 | [`c4ec8d00`](https://stellar.expert/explorer/testnet/tx/c4ec8d005a45f5960df2b9ffa365e907bc376897943589179507b9c4f5228ac2) |
