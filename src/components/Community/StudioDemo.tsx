import { useEffect, useRef, useState } from "react";
import Lottie, { type LottieRefCurrentProps } from "lottie-react";
import { REST_FRAME, stepAt } from "./studioDemoSteps";

type LottieDoc = { op?: number; fr?: number; [k: string]: unknown };

/**
 * The studio building a puzzle (src/assets/studio-demo.json, made with the text-to-lottie
 * skill from the real engine's grid and the studio's own AI drafts). Default export so the
 * community page can React.lazy() it: lottie-react and the 700 KB (70 KB gzipped) animation
 * load only when the card is shown.
 *
 * Played by hand with a capped per-frame delta, as AnimatedLogo does: lottie-web is
 * time-based and, started while the page is busy, jumps straight to the end. It loops while
 * the card is on screen and the tab is visible, and pauses otherwise. Under reduced motion it
 * rests on the finished puzzle. `onStep` reports the step being shown, or null at rest.
 */
export default function StudioDemo({ label, onStep, reduceMotion }: { label: string; onStep?: (step: number | null) => void; reduceMotion: boolean }) {
  const [data, setData] = useState<LottieDoc | null>(null);
  const lottie = useRef<LottieRefCurrentProps | null>(null);
  const box = useRef<HTMLDivElement | null>(null);
  const raf = useRef(0);
  const frame = useRef(0);
  const visible = useRef(false);
  const lastStep = useRef<number | null>(-1);
  const stepCallback = useRef(onStep);
  stepCallback.current = onStep;

  useEffect(() => {
    let active = true;
    void import("../../assets/studio-demo.json").then((m) => {
      if (active) setData((m.default ?? m) as LottieDoc);
    });
    return () => {
      active = false;
    };
  }, []);

  const report = (step: number | null) => {
    if (step === lastStep.current) return;
    lastStep.current = step;
    stepCallback.current?.(step);
  };

  const ready = () => {
    const anim = lottie.current;
    if (!anim || !data?.op) return;
    if (reduceMotion) {
      anim.goToAndStop(REST_FRAME, true);
      report(null);
      return;
    }
    const total = data.op;
    const fps = data.fr ?? 60;
    let last = performance.now();
    const tick = (now: number) => {
      const dt = (now - last) / 1000;
      last = now;
      if (visible.current && document.visibilityState === "visible") {
        frame.current += Math.min(dt * fps, 3); // capped: a stall drops frames, never skips ahead
        if (frame.current >= total - 1) frame.current = 0; // the animation fades out and in, so the loop is seamless
        anim.goToAndStop(frame.current, true);
        report(stepAt(frame.current));
      }
      raf.current = requestAnimationFrame(tick);
    };
    anim.goToAndStop(0, true);
    raf.current = requestAnimationFrame(tick);
  };

  // Play only while the card is on screen.
  useEffect(() => {
    const el = box.current;
    if (!el || typeof IntersectionObserver === "undefined") {
      visible.current = true;
      return;
    }
    const observer = new IntersectionObserver(([entry]) => {
      visible.current = entry.isIntersecting;
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  useEffect(() => () => cancelAnimationFrame(raf.current), []);

  return (
    <div ref={box} role="img" aria-label={label} className="size-full">
      {data && (
        <Lottie
          lottieRef={lottie}
          animationData={data}
          loop={false}
          autoplay={false}
          onDOMLoaded={ready}
          rendererSettings={{ preserveAspectRatio: "xMidYMid meet" }}
          style={{ width: "100%", height: "100%" }}
        />
      )}
    </div>
  );
}
