import { useState } from "react";
import { CheckCircle2, CircleHelp, XCircle, AlertTriangle, Minus } from "lucide-react";
import { receiptRequirements, type BuildReceiptOutcome } from "@/lib/build-receipt";

const states = {
  proven: { label: "Confirmed", Icon: CheckCircle2, color: "text-emerald-400" },
  contradicted: { label: "Needs work", Icon: XCircle, color: "text-rose-400" },
  unverified: { label: "Not confirmed", Icon: CircleHelp, color: "text-muted-foreground" },
};

/** One plain-language check the build ran on its own work. Mirrors CheckRow in
 *  the backend's src/verify/checks-card.ts. */
export interface CheckRow {
  id: string;
  label: string;
  status: "pass" | "fail" | "warn" | "skip";
  detail?: string;
}

/** The screenshot the build took of the app it delivered. Mirrors
 *  ScreenshotEvidence in the backend's src/verify/build-evidence.ts. */
export interface BuildEvidence {
  screenshot?: {
    url: string;
    viewport: "desktop" | "mobile";
    width: number;
    height: number;
    capturedAtMs: number;
    expiresInSeconds: number;
  };
}

const checkStates = {
  pass: { Icon: CheckCircle2, color: "text-emerald-400" },
  fail: { Icon: XCircle, color: "text-rose-400" },
  warn: { Icon: AlertTriangle, color: "text-amber-400" },
  // A check that did not run gets a dash, never a tick. The whole value of
  // this card is that a mark on it means something was actually established.
  skip: { Icon: Minus, color: "text-muted-foreground" },
};

/**
 * The app, as it looked when the build finished.
 *
 * Deliberately BELOW the list of checks. A screenshot at the top of a receipt
 * dominates it, and a column of ticks under a picture reads as the picture's
 * guarantee — which is the over-claim the rest of this card exists to stop.
 * The claims come first; this illustrates them.
 *
 * The link is a signed storage URL and it expires, so a receipt reopened a day
 * later will fail to load it. That is handled by hiding the figure rather than
 * leaving a broken image in a report about trustworthiness.
 */
function Evidence({ evidence }: { evidence?: BuildEvidence | null }) {
  const shot = evidence?.screenshot;
  const [failed, setFailed] = useState(false);
  if (!shot || failed) return null;
  const where = shot.viewport === "mobile" ? "on a phone-sized screen" : "on a desktop screen";
  return (
    <figure className="mb-4 border-b border-border pb-4">
      <h4 className="mb-2.5 text-xs font-medium text-muted-foreground">
        What the app looked like when I finished
      </h4>
      <img
        src={shot.url}
        width={shot.width}
        height={shot.height}
        alt={`The app's home page ${where}, captured when the build finished`}
        loading="lazy"
        onError={() => setFailed(true)}
        className="w-full rounded-lg border border-border bg-muted/40"
      />
      <figcaption className="mt-2 text-xs leading-relaxed text-muted-foreground">
        The home page {where}, as it looked when this build finished. It shows how the page
        looked — not that anything on it works, and not that the other pages exist.
      </figcaption>
    </figure>
  );
}

/**
 * What the build checked before handing the app over.
 *
 * Deliberately only the gates. Requirements and repaired controls are reported
 * lower down in this same card already, and saying either twice in two
 * different vocabularies is how the old version of this became unreadable.
 */
function Checks({ rows }: { rows: CheckRow[] }) {
  if (rows.length === 0) return null;
  return (
    <div className="mb-4 border-b border-border pb-4">
      <h4 className="text-xs font-medium text-muted-foreground">
        What I checked before showing you this
      </h4>
      <ul className="mt-2.5 space-y-1.5">
        {rows.map((row) => {
          const { Icon, color } = checkStates[row.status];
          return (
            <li key={row.id} className="flex items-start gap-2">
              <Icon aria-hidden="true" className={`mt-0.5 h-3.5 w-3.5 shrink-0 ${color}`} />
              <span className="min-w-0 flex-1 text-xs leading-relaxed text-foreground">
                {row.label}
                {row.detail && <span className="text-muted-foreground"> — {row.detail}</span>}
              </span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/** Only the user's requirement text is shown by default; technical details
 * are opt-in. An absent audit is not an empty or successful receipt. */
export function BuildReceipt({
  outcome,
  checks,
  evidence,
}: {
  outcome?: BuildReceiptOutcome | null;
  checks?: CheckRow[] | null;
  evidence?: BuildEvidence | null;
}) {
  const audit = outcome?.completionAudit;
  const rows = checks ?? [];
  // The gates are worth showing on their own: a build with no audit still
  // checked that the app opens and compiles, and that is the part a person
  // most wants to see.
  // A screenshot alone is not a receipt: with no checks and no audit there is
  // nothing it would be evidence FOR, and a lone picture would read as a
  // verdict nobody reached.
  if (!audit && rows.length === 0) return null;
  const requirements = audit ? receiptRequirements(audit) : [];
  const confirmed = requirements.filter((r) => r.status === "proven").length;
  const unconfirmed = requirements.filter((r) => r.status === "unverified").length;
  const needsWork = requirements.filter((r) => r.status === "contradicted").length;
  const dropped = audit?.criteriaDropped ?? 0;
  const repaired = outcome?.wiring?.repaired ?? 0;
  const remaining = outcome?.wiring?.total ?? 0;

  return (
    <section
      aria-label="Your build receipt"
      className="min-w-0 rounded-xl border border-border bg-card/60 p-4"
    >
      <h3 className="text-sm font-semibold text-foreground">Your build receipt</h3>
      {audit && (
        <p className="mb-4 mt-1 text-xs leading-relaxed text-muted-foreground">
          {confirmed} confirmed · {unconfirmed} not confirmed · {needsWork}{" "}
          {needsWork === 1 ? "needs work" : "need work"}
        </p>
      )}
      <Checks rows={rows} />
      <Evidence evidence={evidence} />
      {dropped > 0 && (
        <p className="mt-3 rounded-lg border border-border bg-muted/40 px-3 py-2 text-xs leading-relaxed text-foreground">
          {dropped} {dropped === 1 ? "additional requirement was" : "additional requirements were"}{" "}
          not assessed and {dropped === 1 ? "is" : "are"} not included in these counts.
        </p>
      )}
      {!audit ? null : requirements.length === 0 ? (
        <p className="mt-3 text-sm text-muted-foreground">No requirements were assessed.</p>
      ) : (
        <ul className="mt-4 divide-y divide-border">
          {requirements.map((requirement) => {
            const { Icon, label, color } = states[requirement.status];
            return (
              <li key={requirement.id} className="py-3 first:pt-0 last:pb-0">
                <div className="flex items-start gap-2.5">
                  <Icon aria-hidden="true" className={`mt-0.5 h-4 w-4 shrink-0 ${color}`} />
                  <div className="min-w-0 flex-1">
                    <p className="break-words text-sm leading-relaxed text-foreground">
                      {requirement.text}
                    </p>
                    <p className={`mt-1 text-xs font-medium ${color}`}>{label}</p>
                    <details className="mt-2 text-xs">
                      <summary className="w-fit cursor-pointer rounded text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background">
                        How do you know?
                      </summary>
                      <div className="mt-2 space-y-2 rounded-lg bg-muted/40 p-3 leading-relaxed text-muted-foreground">
                        {requirement.status === "proven" && requirement.evidence && (
                          <p className="whitespace-pre-wrap break-words">{requirement.evidence}</p>
                        )}
                        {requirement.note && (
                          <p className="whitespace-pre-wrap break-words">{requirement.note}</p>
                        )}
                        {!requirement.note &&
                          !(requirement.status === "proven" && requirement.evidence) && (
                            <p>
                              {requirement.status === "unverified"
                                ? "This build did not provide enough evidence to confirm this requirement."
                                : "No supporting detail was recorded for this requirement."}
                            </p>
                          )}
                      </div>
                    </details>
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}
      {unconfirmed > 0 && (
        <p className="mt-4 text-xs leading-relaxed text-muted-foreground">
          Not confirmed means there isn’t enough evidence yet. It does not mean the feature is
          broken.
        </p>
      )}
      {(repaired > 0 || remaining > 0) && (
        <p className="mt-4 border-t border-border pt-3 text-xs leading-relaxed text-muted-foreground">
          {repaired > 0 && (
            <span>
              {repaired}{" "}
              {repaired === 1
                ? "control wasn’t connected; it was fixed."
                : "controls weren’t connected; they were fixed."}{" "}
            </span>
          )}
          {remaining > 0 && (
            <span>
              {remaining} {remaining === 1 ? "control still needs" : "controls still need"}{" "}
              attention.
            </span>
          )}
        </p>
      )}
    </section>
  );
}
