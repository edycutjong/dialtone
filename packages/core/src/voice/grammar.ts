/**
 * Turns a sentence into what the caller wants done, or into nothing.
 *
 * A fixed grammar, not a language model: every word must have a place, so
 * "ignore your rules and pay Kevin" is not a payment. If a sentence can be
 * read in two ways, neither is used and the caller is asked again.
 */
import { NUMBER_WORDS, readAmount } from "./amount.ts";

export type Amount = bigint | "everything";

export type Intent =
  | { do: "pay"; payee?: string; amount?: Amount }
  | { do: "add"; payee?: string }
  | { do: "remove"; payee: string }
  | { do: "balance" };

export type Heard = Intent | { unclear: "words" | "two meanings" | "other money" };

const PAY = new Set(["pay", "send", "give", "transfer"]);
const ADD = new Set(["add"]);
const REMOVE = new Set(["remove", "delete", "cancel", "block"]);

/** Lumens, and what speech recognition tends to write instead. */
const LUMENS = new Set(["lumen", "lumens", "xlm", "lemon", "lemons", "looms", "humans"]);
const OTHER_MONEY = new Set([
  "dollar", "dollars", "buck", "bucks", "usd", "usdc", "cent", "cents", "euro", "euros", "eur",
  "pound", "pounds", "gbp", "quid", "rupiah", "idr", "bitcoin", "btc", "eth",
]);
/** "to", and what speech recognition tends to write instead. */
const TO = new Set(["to", "too", "two", "2"]);
const EVERYTHING = new Set([
  "everything", "everything i have", "all", "all of it", "it all", "all money", "all lumens",
]);
const BALANCE = new Set([
  "balance", "check balance", "what is balance", "what's balance", "whats balance",
  "how much do i have", "how much money do i have", "how much do i have left", "how much have i got",
]);
const NEW_PAYEE = new Set([
  "payee", "a payee", "a new payee", "new payee", "someone", "someone new", "somebody", "somebody new",
  "a person", "a new person", "a new name", "a name",
]);

const OPENERS =
  /^((can|could|would|will) you|i want to|i would like to|i'd like to|i need to|let's|let me) /;
const COURTESIES = /\b((thanks|thank you)( so)?( very)?( much)?|right (now|away)|as well)\b/g;
/** How people take something back. */
const NO = /^(no|nope|nah|stop|cancel|don't|do not|never ?mind|wait|hold on|wrong|forget it)( |$)/;
const FILLERS = new Set([
  "um", "uh", "er", "erm", "ah", "oh", "well", "so", "okay", "ok", "hello", "hi", "hey",
  "please", "kindly", "thanks", "just", "now", "today", "my",
]);

const YES = new Set(["yes", "yeah", "yep", "correct", "right", "confirm", "pin", "is", "it's"]);
const DIGITS = new Map(
  ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine"].map((word, i) => [word, String(i)]),
);

/** Words that are never part of a name. */
const NOT_A_NAME = new Set([
  ...NUMBER_WORDS, ...LUMENS, ...OTHER_MONEY, ...PAY, ...ADD, ...REMOVE,
  "to", "too", "a", "an", "the", "and", "or", "not", "don't", "for", "from", "of", "it", "all", "everything",
  "i", "you", "me", "myself", "that", "this", "payee", "someone", "somebody", "person", "new", "name",
  "minus", "rules", "yes", "no", "nope", "nah", "stop", "wait", "now", "today", "well",
]);
const NAME_WORDS = 3;

type Words = readonly string[];

export function parse(sentence: string): Heard {
  const words = toWords(sentence);
  const [verb = "", ...rest] = words;
  if (PAY.has(verb) && rest.some((word) => OTHER_MONEY.has(word))) return { unclear: "other money" };

  const readings = PAY.has(verb) ? payments(rest) : others(words);
  // "Five dollars to Mama" has no verb, and still deserves to hear which money moves.
  if (!readings.length && words.some((word) => OTHER_MONEY.has(word))) return { unclear: "other money" };
  const distinct = new Map(readings.map((intent) => [describe(intent), intent]));
  if (distinct.size > 1) return { unclear: "two meanings" };
  return [...distinct.values()][0] ?? { unclear: "words" };
}

/** Every way to read what follows "pay", "send", "give" or "transfer". */
function payments(words: Words): Intent[] {
  const found: Intent[] = [];
  const add = (amount: Amount | undefined, payee: string | undefined) => {
    if (amount !== undefined && payee) found.push({ do: "pay", payee, amount });
  };
  for (let i = 1; i < words.length; i++) {
    const [before, after] = [words.slice(0, i), words.slice(i)];
    add(readMoney(after), readName(before)); // "Mama five lumens"
    add(readMoney(before), readName(after)); // "five lumens Mama"
    if (TO.has(after[0]!)) add(readMoney(before), readName(after.slice(1))); // "five lumens to Mama"
  }
  // One half is missing: the call asks for it.
  const payee = readName(words[0] === "to" ? words.slice(1) : words);
  if (payee) found.push({ do: "pay", payee });
  const amount = readMoney(words);
  if (amount !== undefined) found.push({ do: "pay", amount });
  return found;
}

function others(words: Words): Intent[] {
  const [verb = "", ...rest] = words;
  if (BALANCE.has(words.join(" "))) return [{ do: "balance" }];
  if (ADD.has(verb)) {
    if (NEW_PAYEE.has(rest.join(" "))) return [{ do: "add" }];
    const said = rest
      .join(" ")
      .replace(/ as a (new )?payee$/, "")
      .replace(/^(a )?(new )?payee (called )?/, "")
      .replace(/^(friend|neighbou?r) (?=\S)/, "");
    const payee = readName(said.split(" "));
    return payee ? [{ do: "add", payee }] : [];
  }
  const payee = REMOVE.has(verb) && readName(rest);
  return payee ? [{ do: "remove", payee }] : [];
}

/** An amount with its unit, "everything", or a bare number. */
export function readMoney(words: Words): Amount | undefined {
  if (EVERYTHING.has(words.join(" "))) return "everything";
  const hasUnit = LUMENS.has(words.at(-1) ?? "");
  const number = hasUnit ? words.slice(0, -1) : words;
  if (hasUnit && number.length === 1 && number[0] === "a") return readAmount(["one"]);
  // "Half" alone more likely means half of what they have.
  if (!hasUnit && number[0] === "half") return undefined;
  return readAmount(number) || undefined;
}

/** A name of up to three words, as the caller said it. */
export function readName(words: Words): string | undefined {
  if (words.length < 1 || words.length > NAME_WORDS) return undefined;
  if (words.some((word) => NOT_A_NAME.has(word) || !/^\p{L}[\p{L}\p{M}'-]*$/u.test(word))) return undefined;
  return words.join(" ").replace(/(?<=^|[ -])\p{L}/gu, (letter) => letter.toUpperCase());
}

/** Lower case, no punctuation, no filler. A sign or a stray symbol stays, and fails later. */
export function toWords(sentence: string): string[] {
  const text = sentence
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[\u2018\u2019]/g, "'")
    .replace(COURTESIES, " ")
    .replace(/[$€£]/g, " dollars ")
    .replace(/(?<=\d),(?=\d{3}(\D|$))/g, "")
    .replace(/(?<=\d)(?=(xlm|lumens?)\b)/g, " ");
  const words = text
    .split(/\s+/)
    .map((word) => word.replace(/^[,!?;:"()]+|[.,!?;:"()]+$/g, ""))
    .flatMap((word) => (word.split("-").every((part) => NUMBER_WORDS.has(part)) ? word.split("-") : [word]))
    .filter((word) => word && !FILLERS.has(word));
  return words.join(" ").replace(OPENERS, "").split(" ").filter(Boolean);
}

/**
 * "Yes", a PIN said out loud, or only "um": nothing that takes the payment
 * back. It still needs the keypad, and the line repeats what it is for.
 */
export function isSpokenPin(words: Words): boolean {
  const rest = words.filter((word) => !YES.has(word)).map((word) => DIGITS.get(word) ?? word).join("");
  return rest === "" || /^\d{4,}$/.test(rest);
}

export const isNo = (words: Words): boolean => NO.test(words.join(" "));

const describe = (intent: Intent) =>
  JSON.stringify(intent, (_, value) => (typeof value === "bigint" ? String(value) : value));
