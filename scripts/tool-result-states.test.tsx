/**
 * A tool step the build never ran must not look like one that failed.
 *
 * The owner reported a red "Checking GitHub" on a build whose GitHub call was
 * never made: the backend's cost guard cancelled the pending calls and emitted
 * them as `result: "error"`. Two separate faults sat behind that one badge —
 * the wire value was wrong, and this component had no state for "not run" even
 * if the wire had been right.
 *
 * The forever-spinner is the reason these have to be tested rather than eyed:
 * the socket handler settles a row on `build:tool_result` and IGNORES a result
 * value it does not recognise, so a third value on the wire without a third
 * value here leaves the row spinning for the rest of the session.
 */
import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { MessageRow, type BuildMessage } from "../src/components/ChatPanel";
import { ArchivedGroup } from "../src/components/BuildTimeline";
import { readFileSync } from "node:fs";

const step = (over: Partial<BuildMessage>): BuildMessage => ({
  id: "m1",
  type: "tool_call",
  text: "Checking GitHub",
  tool: "github_query",
  ...over,
});

const html = (msg: BuildMessage): string =>
  renderToStaticMarkup(<MessageRow msg={msg} isLast={false} />);

describe("a step that never ran", () => {
  const cancelled = html(
    step({
      activityStatus: "cancelled",
      cancelReason: "the build reached its spending limit before this step ran",
    }),
  );

  test("says it was not run, and why, in text a person can see", () => {
    // The visible span, not the aria-label: deleting the span left the label's
    // copy behind and a looser assertion stayed green over an invisible reason.
    expect(cancelled).toContain("— not run: the build reached its spending limit");
  });

  test("and the screen reader is told the same thing", () => {
    expect(cancelled).toContain('aria-label="Checking GitHub: not run — the build reached');
  });

  test("is not painted as a failure", () => {
    expect(cancelled).not.toContain("rose-400");
    expect(cancelled).not.toContain("rose-300");
  });

  test("is not still spinning", () => {
    expect(cancelled).not.toContain("animate-spin");
  });

  test("does not claim the step succeeded", () => {
    expect(cancelled).not.toContain("emerald");
  });

  test("still names the step, so it can be identified", () => {
    expect(cancelled).toContain("Checking GitHub");
  });

  test("reads as not-run even with no reason given", () => {
    const bare = html(step({ activityStatus: "cancelled" }));
    expect(bare).toContain("— not run: the build stopped before this step");
    expect(bare).not.toContain("undefined");
    expect(bare).not.toContain("rose-");
  });
});

describe("the other two states are unchanged", () => {
  test("a real failure is still red", () => {
    const failed = html(step({ activityStatus: "failed" }));
    expect(failed).toContain("rose-400");
    expect(failed).not.toContain("not run");
  });

  test("a finished step is still green and says nothing extra", () => {
    const done = html(step({ activityStatus: "done" }));
    expect(done).toContain("emerald");
    expect(done).not.toContain("not run");
  });

  test("a running step still spins", () => {
    expect(html(step({ activityStatus: "running" }))).toContain("animate-spin");
  });

  // The default when no status arrives at all must stay a spinner, not become
  // the new state: an absent status is unknown, not cancelled.
  test("no status at all is still treated as running", () => {
    expect(html(step({}))).toContain("animate-spin");
  });
});

describe("the collapsed earlier-work group", () => {
  const render = (m: BuildMessage) => <MessageRow msg={m} isLast={false} />;

  const group = (m: BuildMessage) =>
    renderToStaticMarkup(<ArchivedGroup messages={[m]} renderMessage={render} />);

  test("a cancelled step does not mark the whole group as failed", () => {
    const out = group(step({ activityStatus: "cancelled", cancelReason: "limit reached" }));
    expect(out).not.toContain("with problems");
    expect(out).toContain("Earlier build");
  });

  test("a genuinely failed step still marks the group", () => {
    expect(group(step({ activityStatus: "failed" }))).toContain("with problems");
  });

  // A step still running must not read as a problem either — the summary is a
  // claim about the group, and "unfinished" is not "broken".
  test("a running step does not mark the group", () => {
    expect(group(step({ activityStatus: "running" }))).not.toContain("with problems");
  });
});

/**
 * The other half of the wire contract. Its twin lives in the backend
 * repository at `scripts/tool-result-contract.test.ts`, which pins the set of
 * `result` values emitted; this pins the set this client accepts. Neither
 * repository can read the other, so each guards its own side and names the
 * twin — the realistic drift is someone adding a fourth value on one side
 * only, and a value this handler does not recognise leaves its row spinning
 * for the rest of the session.
 */
describe("the accepted result values", () => {
  const route = readFileSync(
    new URL("../src/routes/workspace.$projectId.tsx", import.meta.url),
    "utf8",
  );

  test("all three documented values are accepted", () => {
    for (const value of ["success", "error", "cancelled"]) {
      expect(route).toContain(`data.result !== "${value}"`);
    }
  });

  test("an unrecognised value is still ignored rather than guessed at", () => {
    expect(route).toContain("return;");
    expect(/data\.result !== "success" &&\s*\n\s*data\.result !== "error" &&\s*\n\s*data\.result !== "cancelled"/.test(route)).toBe(true);
  });

  test("cancelled maps to its own status, not to failed or done", () => {
    expect(/data\.result === "cancelled"\s*\n\s*\? "cancelled"/.test(route)).toBe(true);
  });

  test("the reason travels with it", () => {
    expect(route).toContain("cancelReason: data.reason.trim()");
  });
});
