/**
 * The preview deadline belongs to the SERVER, and this side has to honour it.
 *
 * Measured on a real build, 2026-12-08: the backend budgeted 90 s for creating
 * the preview sandbox while `next dev`'s cold compile alone is allowed 90 s, so
 * the default framework's preview could not come up — and because check_page,
 * check_types and the tests all need a live sandbox, every gate on that build
 * read "not checked". The backend fix makes that budget framework-aware
 * (180 s on Next.js / TanStack) and SENDS it as `timeoutMs` on
 * `build:preview_loading`.
 *
 * That only reaches the user if this side listens. Two hard-coded 120_000
 * deadlines in the poll fallback were shorter than the new budget, so without
 * this half the client would still declare a healthy preview dead.
 *
 * Guarded here as well as in the backend because neither repository can read
 * the other's source. The backend's half is
 * `lampcode/scripts/repair-context.test.ts` — it asserts the emitter's payload
 * type carries `timeoutMs` and that no call site sends `{ sessionId }` alone.
 */
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";

const src = readFileSync(
  new URL("../src/routes/workspace.$projectId.tsx", import.meta.url),
  "utf8",
);

/** Line-based: block-comment stripping over a file with globs or `*` bullets
 *  in string literals pairs a `/*` with a far-away `*\/` and eats the code in
 *  between. (Hit for real while writing the backend's half of this guard.) */
const stripComments = (s: string): string =>
  s
    .split("\n")
    .filter((line) => {
      const t = line.trim();
      return !(t.startsWith("//") || t.startsWith("/*") || t.startsWith("*"));
    })
    .join("\n");

const code = stripComments(src);

describe("the preview deadline follows the server's budget", () => {
  test("the stripper keeps the code it is asked about", () => {
    expect(code.length).toBeGreaterThan(src.length * 0.5);
    expect(code).toContain("previewBudgetMsRef");
  });

  test("a budget ref exists with a 120 s fallback for an older backend", () => {
    expect(code).toMatch(/const previewBudgetMsRef = useRef\(120_000\)/);
  });

  test("the preview_loading handler reads timeoutMs off the payload", () => {
    expect(code).toMatch(/handlePreviewLoading = \(payload\?: unknown\)/);
    expect(code).toContain('"timeoutMs" in payload');
    expect(code).toMatch(/previewBudgetMsRef\.current = sent/);
  });

  // NaN is the failure that matters: every comparison against NaN is false, so
  // `Date.now() - startedAt > NaN` never fires and the spinner spins for ever
  // on a preview that is never coming. Same shape as the backend's cost-ceiling
  // parseFloat bug — a NaN threshold is not a loose limit, it is no limit.
  test("only a finite positive number moves the deadline", () => {
    expect(code).toMatch(
      /typeof sent === "number" && Number\.isFinite\(sent\) && sent > 0/,
    );
  });

  test("no deadline in the poll fallback is hard-coded any more", () => {
    expect(code).not.toMatch(/Date\.now\(\) - startedAt > 120_000/);
  });

  test("both poll deadlines read the ref", () => {
    const uses = code.match(/Date\.now\(\) - startedAt > previewBudgetMsRef\.current/g) ?? [];
    expect(uses.length).toBe(2);
  });

  test("the handler is still registered on every preview_loading alias", () => {
    expect(code).toMatch(
      /\["build:preview_loading"[\s\S]{0,120}socket\.on\(event, handlePreviewLoading\)/,
    );
  });
});
