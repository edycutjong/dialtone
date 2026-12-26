/** Amounts, the way people say them: "five", "a hundred and twenty", "2.5". */

export const STROOPS_PER_LUMEN = 10_000_000n;
const DECIMALS = 7;

const ONES = [
  "zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine",
  "ten", "eleven", "twelve", "thirteen", "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen",
];
const TENS = ["", "", "twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"];

export const NUMBER_WORDS: ReadonlySet<string> = new Set([
  ...ONES, ...TENS.slice(2), "hundred", "thousand", "point", "half",
]);

type Words = readonly string[];

/** Reads an amount in stroops. Every word has to be part of it. */
export function readAmount(words: Words): bigint | undefined {
  const text = words.join(" ");
  if (/^(\d+(\.\d+)?|\.\d+)$/.test(text)) return stroops(text);
  if (text === "half" || text === "half a") return stroops("0.5");
  if (text.endsWith(" and a half")) return withFraction(words.slice(0, -3), "5");

  const point = words.indexOf("point");
  if (point < 0) return withFraction(words, "");
  const digits = words.slice(point + 1).map((word) => ONES.indexOf(word));
  if (!digits.length || digits.some((digit) => digit < 0 || digit > 9)) return undefined;
  return withFraction(words.slice(0, point), digits.join(""));
}

function withFraction(words: Words, fraction: string): bigint | undefined {
  const whole = readWhole(words);
  return whole === undefined ? undefined : stroops(`${whole}.${fraction}`);
}

function stroops(decimal: string): bigint | undefined {
  const [whole = "", fraction = ""] = decimal.split(".");
  if (whole.length > 12 || fraction.length > DECIMALS) return undefined;
  return BigInt(whole + fraction.padEnd(DECIMALS, "0"));
}

function readWhole(words: Words): number | undefined {
  return readScaled(words, "thousand", 1_000, readHundreds) ?? readHundreds(words);
}

const readHundreds = (words: Words): number | undefined =>
  readScaled(words, "hundred", 100, readTens) ?? readTens(words);

/** "<count> hundred [and] <rest>", and the same for thousands. */
function readScaled(
  words: Words,
  scale: string,
  size: number,
  read: (words: Words) => number | undefined,
): number | undefined {
  const at = words.indexOf(scale);
  if (at < 1) return undefined;
  const count = at === 1 && words[0] === "a" ? 1 : read(words.slice(0, at));
  const after = words.slice(at + 1);
  const rest = after.length ? read(after[0] === "and" ? after.slice(1) : after) : 0;
  return count && rest !== undefined && rest < size ? count * size + rest : undefined;
}

function readTens(words: Words): number | undefined {
  const [first = "", second] = words;
  if (words.length === 1 && ONES.includes(first)) return ONES.indexOf(first);
  const tens = TENS.indexOf(first, 2);
  if (tens < 0 || words.length > 2) return undefined;
  if (second === undefined) return tens * 10;
  const ones = ONES.indexOf(second);
  return ones >= 1 && ones <= 9 ? tens * 10 + ones : undefined;
}

/** Says an amount in words, so that it cannot be misread on the way back. */
export function sayAmount(amount: bigint): string {
  const whole = amount / STROOPS_PER_LUMEN;
  const fraction = (amount % STROOPS_PER_LUMEN).toString().padStart(DECIMALS, "0").replace(/0+$/, "");
  const said = whole < 1_000_000n ? sayWhole(Number(whole)) : whole.toLocaleString("en");
  const decimals = fraction && ` point ${[...fraction].map((digit) => ONES[Number(digit)]).join(" ")}`;
  return `${said}${decimals} ${amount === STROOPS_PER_LUMEN ? "lumen" : "lumens"}`;
}

/**
 * "Fifty" and "fifteen" sound alike, and one is more than three times the
 * other. If an amount has such a number in it, the digits are said as well:
 * "that is five, zero".
 */
export function soundsLikeAnother(amount: bigint): string | undefined {
  const whole = Number(amount / STROOPS_PER_LUMEN);
  const alike = (n: number) => (n >= 13 && n <= 19) || (n >= 30 && n % 10 === 0);
  if (!alike(whole % 100) && !alike(Math.floor(whole / 1_000) % 100)) return undefined;
  return [...String(whole)].map((digit) => ONES[Number(digit)]).join(", ");
}

function sayWhole(n: number): string {
  if (n >= 1_000) return join(`${sayWhole(Math.floor(n / 1_000))} thousand`, n % 1_000);
  if (n >= 100) return join(`${ONES[Math.floor(n / 100)]} hundred`, n % 100);
  if (n < 20) return ONES[n]!;
  const ones = n % 10;
  return TENS[Math.floor(n / 10)]! + (ones ? `-${ONES[ones]}` : "");
}

const join = (head: string, rest: number) =>
  rest === 0 ? head : `${head} ${rest < 100 ? "and " : ""}${sayWhole(rest)}`;
