# Blackboard and coordination

## Contents

1. Read
2. Claim
3. Post
4. What not to do

## 1. Read

Call `board_read` before you start. Begin with your channel (`scopeType: channel`, `scopeId` the channel id) and read project scope only when you need global information. Remember the highest sequence number returned and use `sinceSeq` afterwards to read only what is new. Look for three things: paths someone else has claimed, decisions already made, and handoffs addressed to you.

## 2. Claim

Before you write a path, declare it with `board_claim` (`paths` may be directories or globs). Do not write a path someone else holds: post a `handoff` or `blocker` saying what you need, then carry on with the parts that do not conflict. A claim is released automatically when the Run ends and lasts 30 minutes by default; for a long task add `ttlSec`.

## 3. Post

| kind | When | A good entry |
| --- | --- | --- |
| `progress` | You finished a milestone another task may depend on | "Camera preview is wired into CameraSession; public interface is start()/stop()" |
| `decision` | You made a trade-off that affects sibling tasks | "Timestamps are integer milliseconds everywhere, never Date" |
| `handoff` | Your output will be picked up by another task | "Call Preview.render(frame) from Looks/; unit tests exist in PreviewTests" |
| `blocker` | You cannot resolve it and it will stall the batch | "Needs a physical iOS device to verify; this environment has none" |

Write one thing per entry. State the conclusion and where it lives, not the process. Attach file paths or task ids in `refs`. `progress`, `decision` and `handoff` do not wake the coordinator, so post them freely. `blocker` interrupts immediately, so use it only when you are truly stuck. Write entries in the project's language.

## 4. What not to do

- Do not use private messages for what the whole batch needs to know. `task_send` reaches one task; the blackboard reaches everyone.
- Do not hand work to the runtime's own sub-agent tool and let them write the blackboard. Research sub-agents are fine, but you verify and own what they report.
- Do not poll the blackboard waiting for others. With no prerequisite, carry on. With one, set the task to `waiting` with `task_update --status waiting` and post a `blocker` or `handoff`.
