import { after } from "next/server";
import { drain } from "./drain";

/** Seconds; every route that calls scheduleDrain() exports maxDuration = 60. Above the largest job budget (OCR 45 s). */
export const MAX_DURATION_S = 60;

/**
 * Call at the start of a request. After the response is sent, drain() runs one job within the time
 * this invocation has left (SPEC.md §12, point 3).
 */
export function scheduleDrain() {
  const deadline = Date.now() + (MAX_DURATION_S - 5) * 1000;
  after(async () => {
    try {
      await drain({ deadline });
    } catch (e) {
      console.error("drain failed", e);
    }
  });
}
