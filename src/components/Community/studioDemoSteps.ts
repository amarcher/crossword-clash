/**
 * Where each of the make-your-own card's five steps begins in the studio animation
 * (src/assets/studio-demo.json, 60 fps). They follow the timeline `T` in
 * artifacts/lottie/build-make-steps.mjs: typing, Lay out (and the heatmap), Fill, Draft
 * clues, Suggest titles and Publish. Rebuild the animation, rebuild these.
 */
export const STEP_STARTS = [0, 112, 296, 404, 566] as const;

/** The frame the animation rests on under reduced motion: every step done, before the fade. */
export const REST_FRAME = 690;

/** The step a frame belongs to. */
export function stepAt(frame: number): number {
  let step = 0;
  STEP_STARTS.forEach((start, i) => {
    if (frame >= start) step = i;
  });
  return step;
}
