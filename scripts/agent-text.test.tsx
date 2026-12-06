import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { AgentMarkdown } from "../src/components/AgentText";

/**
 * Cases for the chat prose renderer.
 *
 * The defect these were written for was visible on screen: two stray lines in
 * the chat panel that showed nothing but a bar where backticks had been. The
 * renderer turns a fenced block into a `<pre>` with its own padding and
 * background, and it did that even when the fence had NOTHING between its two
 * lines — so an empty code block became a visible empty box the user could not
 * explain and could not get rid of.
 *
 * `renderToStaticMarkup` is used rather than a DOM so these run with no
 * browser and no act(): this component is pure, and the output is the whole
 * claim.
 */

const html = (text: string) => renderToStaticMarkup(<AgentMarkdown text={text} />);
/** The component always emits its wrapper, so "empty" means an empty wrapper. */
const renders = (text: string) => /<div[^>]*>\s*<\/div>/.test(html(text)) === false;

describe("fenced blocks", () => {
  test("an empty fence renders nothing at all", () => {
    expect(html("```\n```")).not.toContain("<pre");
    expect(renders("```\n```")).toBe(false);
  });

  test("a whitespace-only fence renders nothing either", () => {
    expect(html("```\n   \n\n```")).not.toContain("<pre");
    expect(renders("```\n   \n\n```")).toBe(false);
  });

  test("two empty fences do not become two empty bars", () => {
    // The screenshot's shape: prose, an empty block, prose, another one.
    const out = html("Here is the plan.\n```\n```\nAnd here it is again.\n```\n```");
    expect(out).not.toContain("<pre");
    expect(out).toContain("Here is the plan.");
    expect(out).toContain("And here it is again.");
  });

  test("a fence with real code still renders as a block", () => {
    const out = html("```\nconst x = 1;\n```");
    expect(out).toContain("<pre");
    expect(out).toContain("const x = 1;");
  });

  test("an unterminated fence with content still shows it", () => {
    // Mid-stream the closing fence has not arrived yet. Dropping the body
    // would make the text vanish and reappear as the stream lands.
    expect(html("```\nhalf a file")).toContain("half a file");
  });

  test("an unterminated EMPTY fence shows nothing", () => {
    expect(renders("```")).toBe(false);
    expect(renders("```filename:src/App.tsx")).toBe(false);
  });
});

describe("stray backticks in prose", () => {
  test("a bare triple backtick inside a sentence is not shown raw", () => {
    // `^\s*```/` only catches a fence on its own line, so a stray run in the
    // middle of a sentence used to reach the page as literal backticks.
    const out = html("I wrote it ``` and it works.");
    expect(out).not.toContain("```");
    expect(out).toContain("I wrote it");
    expect(out).toContain("and it works.");
  });

  test("real inline code is untouched", () => {
    const out = html("Call `deployToVercel` next.");
    expect(out).toContain("<code");
    expect(out).toContain("deployToVercel");
  });

  test("a lone backtick is not mistaken for inline code", () => {
    expect(html("the ` character")).toContain("character");
  });
});

describe("prose it must not change", () => {
  test("bold, links and bullets survive", () => {
    const out = html("- **Live** at [the url](https://x.dev)");
    expect(out).toContain("<strong");
    expect(out).toContain("https://x.dev");
    expect(out).toContain("<li");
  });

  test("no model text can carry markup into the page", () => {
    const out = html("<img src=x onerror=alert(1)>");
    expect(out).not.toContain("<img");
  });
});
