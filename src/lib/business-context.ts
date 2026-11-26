/**
 * What the project is for, in the owner's words.
 *
 * Shared between the panel that edits it and the header that shows whether it
 * has ever been filled in, so it lives here rather than beside the component:
 * a file that exports both a component and a helper breaks Fast Refresh.
 *
 * These shapes MUST match `businessContextSchema` in the backend's
 * `src/server/routes/projects.ts` — appDescription ≤ 500, userType ≤ 100,
 * industry ≤ 100. A longer value is rejected with a 400, so the inputs enforce
 * the limits rather than letting a save fail after the user has typed.
 */
export type BusinessContext = {
  appDescription?: string;
  userType?: string;
  isMultiTenant?: boolean;
  hasPaidFeatures?: boolean;
  industry?: string;
};

/** Backend limits, mirrored so the UI cannot produce a 400. */
export const MAX_APP_DESCRIPTION = 500;

/** True once the owner has said anything at all — including answering "no" to a
 *  toggle, which is an answer and not an absence. */
export function hasFilledContext(bc: BusinessContext): boolean {
  return !!(
    bc.appDescription ||
    bc.userType ||
    bc.industry ||
    bc.isMultiTenant !== undefined ||
    bc.hasPaidFeatures !== undefined
  );
}
