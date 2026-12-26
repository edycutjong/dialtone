import { Asset, Networks, rpc } from "@stellar/stellar-sdk";

export const RPC_URL = "https://soroban-testnet.stellar.org";
export const FRIENDBOT_URL = "https://friendbot.stellar.org";
export const PASSPHRASE = Networks.TESTNET;

/** Native XLM as a token contract. */
export const XLM_TOKEN = Asset.native().contractId(PASSPHRASE);
export const STROOPS_PER_XLM = 10_000_000n;

/** OpenZeppelin's contracts, already on testnet. See contracts/wasm/README.md. */
export const OPENZEPPELIN = {
  accountWasmHash: "c514d35ea67eaea9bfc1fb3327854c0c06111bc1ddebd4fe217c504c1004b9e1",
  ed25519Verifier: "CAAVTMCBXEIBPR64EAASKFXERVPYFZA2JYP5A3BG6PESWEFUJX5IHKN4",
  webauthnVerifier: "CC7EKIHQP3TN4CARQDND6CEOY2UXLWWC2X5GHTD5NLAT7BG5GPZIOM3F",
  spendingLimit: "CC3CEYQAP6NPNFIYSWL5MVZRCPJZGWX4XO7WDEJOUVGO2FZX5OONYPA5",
} as const;

export const server = () => new rpc.Server(RPC_URL);

export const explorer = {
  tx: (hash: string) => `https://stellar.expert/explorer/testnet/tx/${hash}`,
  contract: (id: string) => `https://stellar.expert/explorer/testnet/contract/${id}`,
};
