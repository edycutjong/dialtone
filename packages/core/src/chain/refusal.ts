/**
 * Turns a failed call into the contract error behind it.
 *
 * When an account refuses a call, the network reports a generic
 * `Error(Auth, InvalidAction)`. The contract error that caused it is in the
 * diagnostic events.
 */
import { StrKey, xdr } from "@stellar/stellar-sdk";
import { CONTRACT_ERROR_REGISTRY } from "smart-account-kit";

const DIALTONE_ERRORS: Record<number, string> = {
  4100: "BookNotInitialised",
  4101: "AlreadyInitialised",
  4102: "DelayOutOfRange",
  4103: "MaxPendingOutOfRange",
  4104: "CooldownOutOfRange",
  4105: "PayeeIsAccount",
  4106: "AlreadyListed",
  4107: "InCooldown",
  4108: "TooManyPending",
  4109: "NotListed",
  4110: "NotPending",
  4150: "PayeeStillHolding",
  4151: "PayeeAwaitingApproval",
  4152: "PayeeNotActive",
  4153: "NotWhitelistedCall",
  4154: "BadArgs",
  4155: "NoSigner",
  4156: "NotInstalled",
  4157: "AlreadyInstalled",
  4158: "TooManyInstalls",
  4159: "BadParams",
  4160: "BookNotInitialised",
  4161: "RegistryUnavailable",
};

/** The network's own token contract. */
const TOKEN_ERRORS: Record<number, string> = {
  1: "InternalError",
  2: "OperationNotSupportedError",
  3: "AlreadyInitializedError",
  4: "UnauthorizedError",
  5: "AuthenticationError",
  6: "AccountMissingError",
  7: "AccountIsNotClassic",
  8: "NegativeAmountError",
  9: "AllowanceError",
  10: "BalanceError",
  11: "BalanceDeauthorizedError",
  12: "OverflowError",
  13: "TrustlineMissingError",
};

export interface Refusal {
  code: number;
  name: string;
  /** The contract that raised it. */
  contract: string | undefined;
}

export const errorName = (code: number): string | undefined =>
  DIALTONE_ERRORS[code] ?? CONTRACT_ERROR_REGISTRY[code]?.name ?? TOKEN_ERRORS[code];

/** The first contract error in the diagnostics: the one that started the failure. */
export function findRefusal(events: readonly xdr.DiagnosticEvent[]): Refusal | undefined {
  for (const { event } of events) {
    for (const topic of event.body.v0.topics) {
      if (topic.type !== "scvError" || topic.error.type !== "sceContract") continue;
      const code = topic.error.contractCode;
      return {
        code,
        name: errorName(code) ?? `#${code}`,
        contract: event.contractId ? StrKey.encodeContract(event.contractId.value) : undefined,
      };
    }
  }
  return undefined;
}
