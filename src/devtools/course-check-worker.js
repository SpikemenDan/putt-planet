/**
 * DX2: checks the courses with staged gameplay overrides before "Apply and reload" (src/devtools/gameplay-tuner.js).
 *
 * The course checks read TUNING (for example the ball radius in the geometry integrity checks) when their modules load,
 * so they cannot be re-run with other values on the page that is already running. A module worker has its own, fresh
 * module graph: it sets the overrides global first, then loads the courses exactly as the reloaded page would.
 * One worker per check; the page terminates it after the reply. Message in: {tuning} (nested overrides).
 * Reply: {problems: string[]}, empty when every course loads.
 */

self.onmessage = async ({ data }) => {
  try {
    globalThis.__PP_DEV_TUNING__ = data?.tuning ?? {}; // TUNING_OVERRIDES_GLOBAL in src/shared/tuning.js
    const { TUNING_STARTUP } = await import('../shared/tuning.js');
    if (TUNING_STARTUP.problem) { self.postMessage({ problems: [TUNING_STARTUP.problem] }); return; }
    const { createCourseDocument } = await import('../courses/document.js');
    createCourseDocument();
    self.postMessage({ problems: [] });
  } catch (error) {
    const lines = String(error?.message ?? error).split('\n').filter(line => line && line !== 'Invalid course export:');
    self.postMessage({ problems: lines.length ? lines : ['The course check failed'] });
  }
};
