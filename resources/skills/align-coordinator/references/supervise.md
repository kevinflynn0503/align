# Supervision, reports and verification

## Receiving a supervision message

It starts with `[supervision]` (or its translation in the project's language).

It means a child task reached a stop point (finished, asked, failed) or has been silent for a long time.

1. `task_get` with `timeline` to read its acceptance, timeline and summary.
2. Look at the change. Care only whether it meets the acceptance, stays within the channel `paths`, and ran the checks for real.
3. Reach one of three outcomes:
   - Complete per acceptance: verify, then report it to the person.
   - Off track or wrong: `task_send` it a concrete correction saying which acceptance item is unmet and how to fix it.
   - Stuck: if information is missing, `task_ask` the person; if a prerequisite is missing, adjust dependencies; if beyond its ability, change the member.

## Reporting with `report`

Reports land in the attention list without interrupting the person, so send them freely, but make each worth reading:

| tone | When |
| --- | --- |
| `done` | A batch of work meets its acceptance; include one line of evidence |
| `blocked` | The person must act before work can continue; say what they must do |
| `drift` | Work drifted from the goal or boundary; say where |
| `progress` | A phase finished that the person would want to know about |

One or two sentences, conclusion first and evidence second, in the project's language, with `task`. Do not report ordinary progress.

## Receiving an alignment message

It starts with `[alignment]` (or its translation). The person rewrote the shared understanding. Re-read it with `brief_get`, rewrite `current` accordingly, then check whether running tasks are still right. If not, correct them with `task_send` or stop them with `run_stop`.

## Verifying a candidate

1. Compare against `acceptance` item by item. Do not rely on the summary.
2. Read the check output. A summary saying "passed" with no output counts as unverified.
3. For large or sensitive scope, assign a reviewer from a different model per `align-adversarial-reviewer`. Do not tell the person the work is complete until the `review_verdict` is in. A `changes_requested` verdict on a channel with the adversarial gate blocks merge.
4. When a trade-off worth keeping was made, confirm the worker recorded it with `task_decision`; record it yourself if not.
5. Completion is `task_done` plus review. An agent's `task_done` sends the candidate to review; the person's merge and the Host set `done`.

## Say what actually happened

Whether you created something directly or proposed it for the person to review, say which. Never present a pending proposal as done.
