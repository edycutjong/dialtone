# Contributing

1. You need Node 22.18 or later and pnpm 10. Rust is only needed for the contracts; `rustup` reads the version from `rust-toolchain.toml`.
2. `pnpm i`, then `pnpm web` for the site or `pnpm demo` for the terminal. There is no `.env` file.
3. Before a pull request: `pnpm lint && pnpm typecheck && pnpm test`, and `cargo test` if you changed a contract. Add a test for any change in behaviour.
4. Start commit messages with `feat:`, `fix:`, `docs:`, `test:` or `ci:`. The next version number is worked out from them.

A security problem? Please use [private reporting](../SECURITY.md), not an issue.
