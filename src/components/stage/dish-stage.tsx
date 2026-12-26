"use client";
// The swipeable dish stage. The 3D scene sits on a transparent canvas; the page colour, giant word and text are plain HTML,
// so everything except the picture works without WebGL and is readable by screen readers.
import { useEffect, useRef, useState } from "react";
import type { StageDish } from "./dishes";
import type { Stage } from "./scene";

type Props = {
  dishes: StageDish[];
  action: (dish: StageDish) => React.ReactNode;
  onChange?: (dish: StageDish) => void;
  heading?: React.ReactNode;
  className?: string;
};

export function DishStage({ dishes, action, onChange, heading, className = "" }: Props) {
  const [index, setIndex] = useState(0);
  const canvas = useRef<HTMLCanvasElement>(null);
  const stage = useRef<Stage | null>(null);
  const words = useRef<HTMLDivElement>(null);
  const drag = useRef<number | null>(null);
  const now = useRef(dishes[0]);
  const dish = dishes[index];

  useEffect(() => {
    let gone = false;
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    import("./scene")
      .then(({ createStage }) => {
        if (gone || !canvas.current) return;
        stage.current = createStage(canvas.current, still, () => words.current?.offsetHeight ?? 0);
        stage.current.show(now.current.key, 1);
      })
      .catch((e) => console.warn("3D is not available here:", e)); // the words and buttons still work
    return () => {
      gone = true;
      stage.current?.dispose();
      stage.current = null;
    };
  }, []);

  function go(to: number, direction = to > index ? 1 : -1) {
    const next = (to + dishes.length) % dishes.length;
    if (next === index) return;
    setIndex(next);
    now.current = dishes[next];
    stage.current?.show(dishes[next].key, direction);
    onChange?.(dishes[next]);
  }

  return (
    <section
      aria-roledescription="carousel"
      aria-label="Dishes to try"
      className={`relative isolate flex touch-pan-y flex-col overflow-hidden transition-colors duration-700 ${className}`}
      style={{ backgroundColor: dish.bg, color: dish.text }}
      onPointerDown={(e) => {
        if (!(e.target as HTMLElement).closest("button, a, input")) drag.current = e.clientX;
      }}
      onPointerMove={(e) => {
        const box = e.currentTarget.getBoundingClientRect();
        stage.current?.tilt(((e.clientX - box.left) / box.width) * 2 - 1, ((e.clientY - box.top) / box.height) * 2 - 1);
      }}
      onPointerUp={(e) => {
        const moved = drag.current == null ? 0 : e.clientX - drag.current;
        drag.current = null;
        if (Math.abs(moved) > 45) go(index + (moved < 0 ? 1 : -1), moved < 0 ? 1 : -1);
      }}
      onPointerCancel={() => (drag.current = null)}
    >
      <p
        key={dish.word}
        aria-hidden
        className="stage-word pointer-events-none absolute inset-x-0 top-[9%] -z-20 text-center font-display leading-none font-extrabold select-none"
        style={{ color: dish.deep, fontSize: `clamp(4rem, ${Math.min(34, 160 / dish.word.length).toFixed(1)}cqw, 25rem)` }}
      >
        {dish.word}
      </p>
      <canvas ref={canvas} aria-hidden className="absolute inset-0 -z-10 size-full" />
      {heading}
      <div ref={words} className="mt-auto">
        <div className="flex items-end justify-between gap-4 p-5 md:px-8">
          <div aria-live="polite" className="min-w-0">
            <h2 className="font-display text-3xl leading-none font-bold md:text-4xl">{dish.name}</h2>
            <p className="mt-2 max-w-xs">{dish.line}</p>
          </div>
          {action(dish)}
        </div>
        {dishes.length > 1 && (
          <div className="flex items-center justify-between gap-3 px-5 pb-5 md:px-8 md:pb-7">
            <div className="flex gap-1">
              {dishes.map((d, i) => (
                <button
                  key={d.key}
                  aria-label={`Show ${d.name}`}
                  aria-current={i === index}
                  onClick={() => go(i)}
                  className="group grid size-9 place-items-center rounded-full"
                >
                  <span
                    className={`rounded-full border-2 border-current transition-all duration-300 ${i === index ? "size-7" : "size-4 group-hover:size-5"}`}
                    style={{ background: i === index ? d.deep : d.bg }}
                  />
                </button>
              ))}
            </div>
            <div className="flex gap-2">
              {([-1, 1] as const).map((s) => (
                <button
                  key={s}
                  aria-label={s < 0 ? "Previous dish" : "Next dish"}
                  onClick={() => go(index + s, s)}
                  className="grid size-11 place-items-center rounded-full bg-white/20 transition-colors hover:bg-white hover:text-ink"
                >
                  <svg
                    viewBox="0 0 24 24"
                    className="size-5"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2.2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden
                  >
                    <path d={s < 0 ? "M15 5l-7 7 7 7" : "M9 5l7 7-7 7"} />
                  </svg>
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
