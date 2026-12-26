"use client";
// Voice ordering with the browser's own speech engine: no extra service or key.
// Listening works in Chrome, Edge and Safari. Where it is missing, `supported` is false and the button is hidden.
import { useRef, useState, useSyncExternalStore } from "react";

type Recognition = {
  lang: string;
  interimResults: boolean;
  start(): void;
  stop(): void;
  onresult: (e: { results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void;
  onend: () => void;
  onerror: () => void;
};

const engine = () => {
  const w = window as unknown as Record<string, (new () => Recognition) | undefined>;
  return w.SpeechRecognition ?? w.webkitSpeechRecognition;
};

export function useVoice(onHeard: (text: string) => void) {
  const supported = useSyncExternalStore(
    () => () => {},
    () => Boolean(engine()),
    () => false, // on the server
  );
  const [listening, setListening] = useState(false);
  const active = useRef<Recognition | null>(null);

  function toggle() {
    if (listening) return active.current?.stop();
    const Engine = engine();
    if (!Engine) return;
    window.speechSynthesis?.cancel(); // don't listen to ourselves
    const rec = new Engine();
    rec.lang = "en-IN"; // Indian English also copes with Hinglish in Roman script
    rec.interimResults = false;
    rec.onresult = (e) => onHeard(Array.from(e.results, (r) => r[0].transcript).join(" "));
    rec.onend = () => setListening(false);
    rec.onerror = () => setListening(false);
    active.current = rec;
    rec.start();
    setListening(true);
  }
  return { supported, listening, toggle };
}

export function speak(text: string) {
  if (!("speechSynthesis" in window) || !text) return;
  window.speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text.replace(/₹/g, "rupees "));
  u.lang = "en-IN";
  window.speechSynthesis.speak(u);
}
