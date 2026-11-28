import { describe, expect, it } from "vite-plus/test";

import { docJsonToMarkdown, markdownToDocJson, RAW_MARKDOWN_NODE } from "./docMarkdown";

const normalize = (markdown: string) => docJsonToMarkdown(markdownToDocJson(markdown));

const RICH = `---
title: Launch plan
tags: [a, b]
---

Intro paragraph with **bold**, *italic*, ~~gone~~, \`code\`, a [link](https://example.com "Example")
and a soft break, plus snake_case_names, 2 * 3, a <tag> and https://t3.codes bare.

Setext heading
==============

### Third *level*

* star bullet
* second
  1. nested ordered
  2. again
     - [ ] deep task
     - [x] done task

- [ ] todo one
- [x] todo two
- plain after tasks

3) starts at three
4) four

> Quote with **bold**
>
> > nested quote

\`\`\`ts title="a.ts"
const a = 1;

console.log(a);
\`\`\`

    indented code

---

| Col A | Col B |
| ----- | :---: |
| 1     | two   |

Paragraph with an image ![alt](./img.png) inside.

<div align="center">html block</div>

Footnote ref[^1].

[^1]: The note.

Line with hard break\\
after it.

\\# not a heading, 1\\. not a list, \\- not a bullet, \\*not italic\\*
`;

describe("doc markdown", () => {
  it("round-trips a rich document stably", () => {
    const once = normalize(RICH);
    expect(normalize(once)).toBe(once);
    expect(once).toMatchInlineSnapshot(`
      "---
      title: Launch plan
      tags: [a, b]
      ---

      Intro paragraph with **bold**, *italic*, ~~gone~~, \`code\`, a [link](https://example.com "Example")
      and a soft break, plus snake_case_names, 2 * 3, a <tag> and https://t3.codes bare.

      # Setext heading

      ### Third *level*

      - star bullet
      - second
        1. nested ordered
        2. again
           - [ ] deep task
           - [x] done task

      * [ ] todo one
      * [x] todo two

      - plain after tasks

      3. starts at three
      4. four

      > Quote with **bold**
      >
      > > nested quote

      \`\`\`ts title="a.ts"
      const a = 1;

      console.log(a);
      \`\`\`

      \`\`\`
      indented code
      \`\`\`

      ---

      | Col A | Col B |
      | ----- | :---: |
      | 1     | two   |

      Paragraph with an image ![alt](./img.png) inside.

      <div align="center">html block</div>

      Footnote ref[^1].

      [^1]: The note.

      Line with hard break\\
      after it.

      \\# not a heading, 1. not a list, - not a bullet, \\*not italic\\*
      "
    `);
  });

  it("keeps frontmatter and tables verbatim as raw blocks", () => {
    const json = markdownToDocJson(RICH);
    const raw = (json.content ?? [])
      .filter((node) => node.type === RAW_MARKDOWN_NODE)
      .map((node) => node.content?.[0]?.text);
    expect(raw).toContain("---\ntitle: Launch plan\ntags: [a, b]\n---");
    expect(raw).toContain("| Col A | Col B |\n| ----- | :---: |\n| 1     | two   |");
    expect(raw).toContain("Paragraph with an image ![alt](./img.png) inside.");
  });

  it("models nested and task lists", () => {
    const json = markdownToDocJson("- a\n  - [ ] b\n  - [x] c\n- d\n");
    expect(json.content).toEqual([
      {
        type: "bulletList",
        content: [
          {
            type: "listItem",
            content: [
              { type: "paragraph", content: [{ type: "text", text: "a" }] },
              {
                type: "taskList",
                content: [
                  {
                    type: "taskItem",
                    attrs: { checked: false },
                    content: [{ type: "paragraph", content: [{ type: "text", text: "b" }] }],
                  },
                  {
                    type: "taskItem",
                    attrs: { checked: true },
                    content: [{ type: "paragraph", content: [{ type: "text", text: "c" }] }],
                  },
                ],
              },
            ],
          },
          {
            type: "listItem",
            content: [{ type: "paragraph", content: [{ type: "text", text: "d" }] }],
          },
        ],
      },
    ]);
    expect(normalize("- a\n  - [ ] b\n  - [x] c\n- d\n")).toBe("- a\n  - [ ] b\n  - [x] c\n- d\n");
  });

  it("escapes typed text that would otherwise turn into syntax", () => {
    const markdown = docJsonToMarkdown({
      type: "doc",
      content: [
        { type: "paragraph", content: [{ type: "text", text: "# not heading [a](b) *x* `y`" }] },
        { type: "paragraph", content: [{ type: "text", text: "1. not a list" }] },
      ],
    });
    expect(markdown).toBe("\\# not heading \\[a](b) \\*x\\* \\`y\\`\n\n1\\. not a list\n");
    expect(normalize(markdown)).toBe(markdown);
  });
});
