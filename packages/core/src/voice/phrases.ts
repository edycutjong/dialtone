/**
 * Everything the line says. Each sentence is a template, filled with the name
 * and the amount that were understood. Nothing else the caller said is
 * repeated, and the amount they hear is the amount that is signed.
 */
import { sayAmount, soundsLikeAnother } from "./amount.ts";
import type { Label } from "./labels.ts";

export const say = {
  greeting: "Hello. Who would you like to pay?",
  unclear: "I did not catch that. You can say: send five to Mama.",
  twoMeanings: "I heard two different amounts. Please say the amount and the name again.",
  otherMoney: "This account sends lumens. Please say how many lumens.",
  askGuardian: "I still do not understand. Please ask your guardian for help. Goodbye.",
  useKeypad: "Please use the keypad, and do not say your PIN out loud.",
  wrongPin: "That PIN is not right. Please try again.",
  locked: "That PIN is not right. Nothing was sent. Goodbye.",
  stopped: "All right. Nothing was sent.",
  ended: "This call has ended.",
  whoToPay: (amount: bigint | "everything") =>
    `${capital(amount === "everything" ? "everything you have" : sayAmount(amount))}. Who to?`,
  howMuch: (name: string) => `How much for ${name}?`,
  whoToAdd: "What do you call them?",
  askCode: (name: string) => `Please key in the six-digit code ${name} gave you.`,
  badCode: "That code does not look right. Please try again.",
  noSuchCode: "I do not know that code. It may be too old. Please try again.",
  alreadyKnown: (name: string) => `You already have a ${name}. Nothing was added.`,
  unknownPayee: (name: string) => `I do not have anyone called ${name}. Nothing was sent.`,
  onlyGuardian: (name: string) => `Only your guardian can remove ${name}. Nothing was changed.`,
  balance: (amount: bigint) => `You have ${sayAmount(amount)}.`,
  nothingToSend: "Your account is empty. Nothing was sent.",
  paid: (name: string, amount: bigint, hash: string) =>
    `Done. ${capital(sayAmount(amount))} went to ${name}. Your receipt ends in ${spell(hash.slice(-4))}.`,
  held: (name: string) => `I have asked for ${name}. New names have to wait before you can pay them.`,
  offline: "Something went wrong on the line. Nothing was sent. Please try again.",
  unconfirmed: "I could not confirm that. Please check with your guardian before you try again.",
};

export function readBackPayment(label: Label, amount: bigint, everything: boolean): string {
  const digits = soundsLikeAnother(amount);
  const sum = [everything && "everything you have", sayAmount(amount), digits && `that is ${digits}`];
  const who = label.unproven ? `${label.name}, whose address ends in ${spell(label.address.slice(-4))}` : label.name;
  return `${capital(sum.filter(Boolean).join(", "))}, to ${who}. Enter your PIN to confirm.`;
}

export const readBackRequest = (name: string) => `Add ${name} as a new name. Enter your PIN to confirm.`;

/** Says why the account refused, without saying when to try again: a thief may be listening. */
export function sayRefusal(did: "pay" | "add", error: string, name: string): string {
  if (did === "add") {
    const reason: Record<string, string> = {
      TooManyPending: "Too many new names are waiting. Your guardian can clear them.",
      InCooldown: `${name} was stopped by your guardian.`,
      AlreadyListed: "That person is already on your list.",
    };
    return `Nothing was added. ${reason[error] ?? "Your account refused it."}`;
  }
  const reason: Record<string, string> = {
    PayeeStillHolding: `${name} is new, and still on hold.`,
    PayeeAwaitingApproval: `${name} is new, so your guardian has to say yes first.`,
    PayeeNotActive: `${name} is not on your account's list.`,
    BalanceError: "You do not have that much.",
    SpendingLimitExceeded: "That is more than your account allows right now.",
  };
  return `Nothing was sent. ${reason[error] ?? "Your account refused it."}`;
}

const spell = (text: string) => [...text.toUpperCase()].join(" ");
const capital = (text: string) => text[0]!.toUpperCase() + text.slice(1);
