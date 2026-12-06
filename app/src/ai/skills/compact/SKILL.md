---
name: compact
description: >-
  Frees up context by summarizing the chat.
disable-model-invocation: true
context: fork
argument-hint: '[instructions]'
metadata:
  inksprite-output: summary
  inksprite-summary: Free up context by summarizing the chat.
---

Summarize this chat so that it can be continued in another session, without the transcript itself.

Your summary should incorporate any previous summaries. Only this summary, and any documents in the project, will be available in the new session.
