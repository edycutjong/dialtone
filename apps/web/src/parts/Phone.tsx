/** The phone on the kitchen table: pick it up, say it, hear it back, press the PIN. */
import { type FormEvent, useEffect, useRef, useState } from "react";
import { canListen, listen } from "../listen.ts";
import { act, useStore } from "../session/store.ts";
import { STEPS } from "./OpenAccount.tsx";
import { glide } from "./Slip.tsx";
import { dialTone, hush, KEYS, keyTone, setMuted, speak } from "../sound.ts";
import { MicIcon, MutedIcon, SoundIcon } from "./icons.tsx";

const LETTERS: Record<string, string> = { 2: "ABC", 3: "DEF", 4: "GHI", 5: "JKL", 6: "MNO", 7: "PQRS", 8: "TUV", 9: "WXYZ", 0: "OPER" };
const LENGTH = { code: 6, pin: 4 };

const Handset = ({ up }: { up: boolean }) => (
  <svg className={`handset ${up ? "handset--up" : ""}`} viewBox="0 0 600 130" aria-hidden="true">
    <path className="handset__body" d="M34 40C34 14 66 8 112 8h376c46 0 78 6 78 32v48c0 20-14 32-36 32h-72c-22 0-34-12-34-30 0-16-10-24-28-24H204c-18 0-28 8-28 24 0 18-12 30-34 30H70c-22 0-36-12-36-32Z" />
    <path className="handset__shine" d="M70 30c60-10 400-10 460 0" />
    <g className="handset__holes">
      {[0, 1, 2, 3, 4].map((i) => (
        <circle key={i} cx={74 + i * 16} cy={98} r="3" />
      ))}
      {[0, 1, 2, 3, 4].map((i) => (
        <circle key={i} cx={462 + i * 16} cy={98} r="3" />
      ))}
    </g>
  </svg>
);

/** `next` is what the visitor could say now, to see the story. */
export function Phone({ codes, next: hint }: { codes: { name: string; code: string }[]; next: string | undefined }) {
  const { call, busy, record, opening, ready, payees } = useStore();
  const [typed, setTyped] = useState("");
  const [digits, setDigits] = useState("");
  const [down, setDown] = useState("");
  const [quiet, setQuiet] = useState(false);
  const [mic, setMic] = useState<{ can: boolean; stop?: () => void; note?: string }>({ can: false });
  const input = useRef<HTMLInputElement>(null);
  const next = call?.next;
  const wants = next === "code" || next === "pin" ? next : undefined;
  const { heard } = call ?? {};

  useEffect(() => setMic({ can: canListen() }), []);
  useEffect(() => () => void hush(), []);
  useEffect(() => {
    setDigits("");
    if (call) speak(call.line);
    if (next === "speech" && matchMedia("(min-width: 900px)").matches) input.current?.focus();
  }, [call?.turn]);

  const say = (sentence: string) => {
    if (!sentence.trim() || busy) return;
    setTyped("");
    void act((one) => one.say(sentence.trim()));
  };
  const press = (key: string) => {
    keyTone(key);
    setDown(key);
    setTimeout(() => setDown(""), 140);
    if (!wants || busy) return;
    if (key === "*") return setDigits("");
    if (key === "#") return;
    const all = digits + key;
    setDigits(all);
    if (all.length === LENGTH[wants]) void act((one) => one.press(all));
  };
  // The computer's own number keys work too, unless the caller is typing words.
  const latest = useRef(press);
  latest.current = press;
  useEffect(() => {
    const onKey = ({ key, target, metaKey, ctrlKey }: KeyboardEvent) => {
      if (!metaKey && !ctrlKey && !(target instanceof HTMLInputElement) && KEYS.includes(key)) latest.current(key);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  const keypad = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!wants) return;
    input.current?.blur();
    if (matchMedia("(max-width: 760px)").matches) keypad.current?.scrollIntoView({ behavior: glide(), block: "end" });
  }, [wants, call?.turn]);

  const talk = () => {
    if (mic.stop) return mic.stop();
    hush();
    const stop = listen({
      hearing: setTyped,
      heard: say,
      failed: (note) => setMic((now) => ({ ...now, note })),
      over: () => setMic(({ can, note }) => ({ can, ...(note && { note }) })),
    });
    setMic({ can: true, stop });
  };

  const amount = heard && "amount" in heard && heard.amount !== undefined ? heard.amount : undefined;
  const fields = [
    { label: heard?.do === "add" ? "New name" : "Pay", value: heard && "payee" in heard ? heard.payee : "" },
    { label: "Amount", value: amount === undefined ? "" : amount === "everything" ? "everything" : `${Number(amount) / 1e7} XLM` },
  ];
  const known = (who: string) => record?.labels.some(({ name }) => name === who);
  const met = (who: "Kevin" | "Eve") => record && (payees[record.people[who]]?.state ?? "Absent") !== "Absent";
  // Somebody the guardian cancelled cannot be asked for again so soon.
  const about = (who: "Kevin" | "Eve") => (known(who) ? [`Pay ${who} one lumen`] : met(who) ? [] : [`Add ${who}`]);
  const all = ["Send five lumens to Mama", ...about("Kevin"), ...(met("Kevin") ? about("Eve") : []), "How much do I have?"];
  const ideas = hint && all.includes(hint) ? [hint, ...all.filter((idea) => idea !== hint)] : all;
  const asked = heard && "payee" in heard ? heard.payee?.toLowerCase() : undefined;
  // Only the code of the person being added: anybody else's would file their address under this name.
  const theirs = codes.find(({ name }) => name.toLowerCase() === asked);

  return (
    <div className="phone">
      <Handset up={Boolean(call ?? opening)} />
      <div className="phone__body">
       <div className="phone__talk">
        <div className="phone__card" aria-live="polite">
          {call ? (
            <>
              <p className="phone__said typed">{call.said ? `You ${call.said.startsWith("“") ? "said " : ""}${call.said}` : "Connected"}</p>
              <p className="phone__line">{busy ?? call.line}</p>
              <dl className="phone__fields">
                {fields.map(({ label, value }) => (
                  <div key={label}>
                    <dt className="label">{label}</dt>
                    <dd className="typed" key={value}>{value}</dd>
                  </div>
                ))}
              </dl>
            </>
          ) : opening ? (
            <>
              <p className="phone__said typed">Connecting, {opening.length} of {STEPS.length}</p>
              <p className="phone__line">You are getting an account of your own. Watch: Mama is paid at once, and someone new is not.</p>
            </>
          ) : (
            <>
              <p className="phone__said typed">On the hook</p>
              <p className="phone__line">Pick it up, and say who you want to pay.</p>
            </>
          )}
        </div>

        {!call && (
          <button
            type="button"
            className="button button--light"
            disabled={!ready || Boolean(opening)}
            onClick={() => {
              dialTone();
              void act((one) => one.pickUp());
            }}
          >
            {opening ? "Connecting…" : "Pick up the phone"}
          </button>
        )}
        {call && next === "nothing" && (
          <button type="button" className="button button--light" onClick={() => void act(async (one) => one.hangUp())}>
            Hang up
          </button>
        )}

        {wants === "pin" && <aside className="scrap" aria-label="A note by the phone"><p>Your PIN is <b className="typed">2468</b></p></aside>}
        {wants === "code" && !theirs && codes.length > 0 && (
          <aside className="scrap" aria-label="A note by the phone">
            <p>There is no code for that name here. In this story only Kevin and Eve have one.</p>
          </aside>
        )}
        {wants === "code" && theirs && (
          <aside className="scrap" aria-label="A note by the phone">
            <p>{theirs.name}’s code is <b className="typed">{theirs.code.slice(0, 3)} {theirs.code.slice(3)}</b></p>
            <button type="button" className="link" disabled={Boolean(busy)} onClick={() => void act((one) => one.press(theirs.code))}>Key it in for me</button>
          </aside>
        )}

        {wants && (
          <button type="button" className="phone__stop" disabled={Boolean(busy)} onClick={() => void act((one) => one.say("no"))}>
            No, stop
          </button>
        )}

        {call && next === "speech" && (
          <>
            <form
              className="phone__say"
              onSubmit={(event: FormEvent) => {
                event.preventDefault();
                say(typed);
              }}
            >
              <label className="hidden" htmlFor="sentence">Say it, or type it</label>
              <input
                id="sentence"
                ref={input}
                value={typed}
                onChange={(event) => setTyped(event.target.value)}
                placeholder={mic.stop ? "Listening…" : "Send five to Mama"}
                autoComplete="off"
                maxLength={120}
                disabled={Boolean(busy)}
              />
              {mic.can && (
                <button type="button" className={`round ${mic.stop ? "round--on" : ""}`} onClick={talk} disabled={Boolean(busy)} aria-label={mic.stop ? "Stop listening" : "Speak"}>
                  <MicIcon />
                </button>
              )}
              <button type="submit" className="button button--light" disabled={Boolean(busy) || !typed.trim()}>Say</button>
            </form>
            {mic.note && <p className="phone__note">{mic.note}</p>}
            <ul className="ideas" aria-label="Things to say">
              {ideas.map((idea) => (
                <li key={idea}>
                  <button type="button" className={idea === hint ? "is-next" : ""} onClick={() => say(idea)} disabled={Boolean(busy)}>“{idea}”</button>
                </li>
              ))}
            </ul>
            <button type="button" className="phone__stop" disabled={Boolean(busy)} onClick={() => void act(async (one) => one.hangUp())}>
              Hang up
            </button>
          </>
        )}

       </div>
          <div ref={keypad} className={`keypad ${wants ? "keypad--on" : ""}`} role="group" aria-label="Keypad">
            <output className="keypad__digits typed" aria-label={wants === "pin" ? `${digits.length} of 4 PIN digits` : "Digits"}>
              {wants
                ? Array.from({ length: LENGTH[wants] }, (_, i) => (
                    <span key={i} className={digits[i] ? "is-in" : ""}>{digits[i] ? (wants === "pin" ? "•" : digits[i]) : ""}</span>
                  ))
                : null}
            </output>
            {KEYS.map((key) => (
              <button key={key} type="button" className={`key ${down === key ? "key--down" : ""}`} onClick={() => press(key)} aria-label={key === "*" ? "Clear" : key}>
                <b>{key}</b>
                <small>{key === "*" ? "CLEAR" : (LETTERS[key] ?? "")}</small>
              </button>
            ))}
          </div>
      </div>
      <button
        type="button"
        className="phone__sound"
        aria-pressed={!quiet}
        onClick={() => {
          setMuted(!quiet);
          setQuiet(!quiet);
        }}
      >
        {quiet ? <MutedIcon /> : <SoundIcon />} {quiet ? "Sound is off" : "Sound is on"}
      </button>
    </div>
  );
}
