# Compiled contracts

`payee_registry.wasm` and `payee_cooloff.wasm` are built from this repository with Rust 1.97.1
(`rust-toolchain.toml`) and Stellar CLI 30.0.1:

```sh
stellar contract build --locked --optimize --out-dir contracts/wasm
```

`openzeppelin/` holds OpenZeppelin's [stellar-contracts](https://github.com/OpenZeppelin/stellar-contracts)
(MIT), downloaded unchanged from testnet with `stellar contract fetch`. The contract tests run the smart account,
the spending limit and the Ed25519 verifier. The WebAuthn verifier checks a guardian's passkey, which only the web app uses.
All four hashes are in the
[Smart Account Kit deployment list](https://github.com/stellar/smart-account-kit/blob/main/docs/deployments-stellar-accounts-0.8-2026-10-25.md),
the verifiers in its v0.7.3 table.

| File | Version | Testnet contract |
|---|---|---|
| `smart_account.wasm` | v0.8.0 `multisig-account-example` | one per account |
| `spending_limit.wasm` | v0.8.0 `multisig-spending-limit-policy-example` | `CC3CEYQAP6NPNFIYSWL5MVZRCPJZGWX4XO7WDEJOUVGO2FZX5OONYPA5` |
| `ed25519_verifier.wasm` | commit `1e513890`, the build the kit keeps for all wallets | `CAAVTMCBXEIBPR64EAASKFXERVPYFZA2JYP5A3BG6PESWEFUJX5IHKN4` |
| `webauthn_verifier.wasm` | commit `1e513890`, the build the kit keeps for all wallets | `CC7EKIHQP3TN4CARQDND6CEOY2UXLWWC2X5GHTD5NLAT7BG5GPZIOM3F` |

Check them with `shasum -a 256 -c SHA256SUMS` in this folder.
