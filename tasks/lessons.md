# Lessons

## 2026-11-28 — Audit recommended hints and flagged a correct default
**Pattern:** The UX audit assumed a general audience. It proposed captions, "why is this disabled" labels and helper text, and flagged the jam-end default (Called Off when lead is held) as a hidden assumption. Users are experienced NSOs, and that default matches how jams usually end.
**Rule:** Judge every UX finding against `.ux/last-frame.json` (expert NSOs, no hints, few pop-ups). Before flagging a default as wrong, check it against WFTDA practice and the code's actual logic. Confirmations are only justified where data would be lost.
