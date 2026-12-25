import { expect, it } from "vite-plus/test";

import { splitSideReplyProposal } from "./sideReplyStore";

it("takes a side reply's STEER line out as the text to pass on", () => {
  expect(
    splitSideReplyProposal(
      "Sure, I'll tell it.\nSTEER: Also update the docs after the tests pass.",
    ),
  ).toEqual({
    text: "Sure, I'll tell it.",
    proposal: "Also update the docs after the tests pass.",
  });
  expect(splitSideReplyProposal("  It's on step 3 of 5.  ")).toEqual({
    text: "It's on step 3 of 5.",
    proposal: null,
  });
});
