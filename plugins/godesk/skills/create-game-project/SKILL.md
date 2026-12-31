---
name: create-game-project
description: Alias for $create-shareable-prototype. Turn a creator idea, optional rules text, or source document into an editable GoDesk rule game. Use when a creator asks to make, prototype, generate, or adapt a conversation, card, screen, scene, table, or hybrid game and expects a playable shared result.
---

# Create Game Project

This Skill has no separate workflow. Follow `$create-shareable-prototype`
exactly: source in → genre-faithful Kernel → Playability Floor → Shared
Session → Playtest Link.

## Kernel gate

Use the Executable Kernel choice table in `$godesk-plugin-basics` (not a
copy here). A hidden-role source must run `hidden-role-v1`. A hand-play
source must run `hand-play-v1`. A conversation source must run
`conversation-relay-v1`. A placement source must run `harbor-voyage-v1` (harbor-like corpus) or `worker-placement-v1` (generic placement).
`score-race-v1` may execute a source that is itself a point race. It must
not stand in for another genre.

Do not invent a shorter create path. Do not share a themed scoreboard.
