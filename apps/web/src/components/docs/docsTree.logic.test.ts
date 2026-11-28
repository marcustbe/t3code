import type { DocSummary } from "@t3tools/contracts";
import { describe, expect, it } from "vite-plus/test";

import { buildDocsTree, docAncestorKeys, resolveWikiLink } from "./docsTree.logic";

const doc = (id: string): DocSummary => ({
  id,
  title: (id.split("/").at(-1) ?? id).replace(/\.md$/, ""),
  revision: "r",
  updatedAt: "2026-11-28T00:00:00.000Z",
  byteLength: 1,
});

describe("buildDocsTree", () => {
  it("nests a source's docs into folders first, then notes, by name", () => {
    const tree = buildDocsTree([
      doc("@p-1/b.md"),
      doc("@p-1/Clients/Acme/Plan 10.md"),
      doc("@p-1/Clients/Acme/Plan 2.md"),
      doc("@p-1/a.md"),
    ]);
    expect(tree.map((node) => (node.kind === "folder" ? `${node.path}/` : node.doc.title))).toEqual(
      ["Clients/", "a", "b"],
    );
    const clients = tree[0];
    const acme = clients?.kind === "folder" ? clients.children[0] : undefined;
    expect(acme?.kind === "folder" && acme.path).toBe("Clients/Acme");
    expect(
      acme?.kind === "folder" &&
        acme.children.map((node) => (node.kind === "note" ? node.doc.title : "")),
    ).toEqual(["Plan 2", "Plan 10"]);
  });
});

describe("docAncestorKeys", () => {
  it("lists the source and every folder above a doc", () => {
    expect(docAncestorKeys("p-1", "@p-1/Clients/Acme/Plan.md")).toEqual([
      "source:p-1",
      "folder:p-1:Clients",
      "folder:p-1:Clients/Acme",
    ]);
  });
});

describe("resolveWikiLink", () => {
  const docs = [doc("@f-1/A/Idea.md"), doc("@f-1/B/Idea.md"), doc("@f-1/B/Other.md")];

  it("matches by name ignoring case, preferring the linking note's folder", () => {
    expect(resolveWikiLink(docs, "idea", "@f-1/B/Other.md")?.id).toBe("@f-1/B/Idea.md");
    expect(resolveWikiLink(docs, "A/Idea", "@f-1/B/Other.md")?.id).toBe("@f-1/A/Idea.md");
    expect(resolveWikiLink(docs, "Missing", "@f-1/B/Other.md")).toBeNull();
  });
});
