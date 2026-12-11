/**
 * Every settings row is the same shape and the same rhythm: a label on the
 * left, one control on the right, 48px tall whether or not the label carries a
 * second line of explanation.
 *
 * It lives in a module of its own because the Agent editor imports the runtime
 * list and `project.tsx` imports the Agent editor: one shared string, no cycle,
 * and no second copy that drifts a few pixels off (33 §5.4).
 */
export const ROW = "flex min-h-12 min-w-0 items-center justify-between gap-6 py-2";
