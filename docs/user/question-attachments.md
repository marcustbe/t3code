# Answering agent questions

When an agent needs a decision or input from you, the pill above the composer turns into the question and the thread shows a question icon in the sidebar. Pick an option, type your own answer, or do both: what you type is sent along with the options you picked. The chevron folds the question back into a small pill; click it to open it again.

Agents ask with Ghost's `ask_user` tool or their provider's own question tool. An `ask_user` question stays open after the agent's turn ends; your answer starts the next turn, or steers the one still running. Dismiss it with **×** to leave it unanswered. Stopping the agent also closes its open questions.

## Files in question answers

When an agent asks a question that accepts a custom answer, you can attach files or paste images alongside (or instead of) a typed response.

- **Web and desktop**: Click **Attach files** or paste an image into the answer field.
- **Mobile**: Tap the attachment button to choose photos or files.

### Behavior and limits

- **Limits**: Up to 100 files across one set of answers, with the same per-file and image size limits as the [composer](./composer.md#attach-files).
- **Per-question drafts**: Each question keeps its own attachments while you move between questions, separate from your main composer draft. Wait for uploads to finish before submitting.
- **How the agent sees them**: Files upload to the thread's environment (including remote environments), and the agent receives their saved file paths with your answer.
- **Availability**: Only shown for questions that accept custom text (not fixed-choice-only questions). Requires an up-to-date server.
- **Cleanup**: Submitted attachments stay in thread history and are cleaned up when you revert past or delete the thread.
