import type { Contracts } from "@dialtone/core/chain";
import deployment from "../../../../deployments/testnet.json";

export const contracts: Contracts = {
  registry: deployment.contracts.payeeRegistry.id,
  cooloff: deployment.contracts.payeeCooloff.id,
  token: deployment.token.id,
};
