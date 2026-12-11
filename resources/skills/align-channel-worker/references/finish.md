# Handing in a candidate

## Checklist before handing in

- [ ] Every project check ran, and I saw passing output.
- [ ] Every `acceptance` item has behaviour or evidence behind it.
- [ ] All changes are inside the channel `paths`; no debug code, temporary files or unrelated formatting remain.
- [ ] I did not touch `.work/` or global CLI configuration, and did not commit.
- [ ] Decisions that affect later work are recorded with `task_decision`.
- [ ] Files the person needs are uploaded and mentioned in the summary.

## Summary template

The `summary` of `task_done` has four parts of one to three sentences each. Write the whole summary, including the labels, in the project's language (see `align-core`); the labels below are what each part must cover.

```
What changed: <files or behaviour, no diff pasted>
How it was verified: <commands run and results; for manual checks, steps and what was observed>
Acceptance check: <one line per item: acceptance 1 -> evidence; acceptance 2 -> evidence>
Risks and findings: <what was not done, what is uncertain, what you noticed but left alone; "none" if nothing>
```

If you created tasks while working, add their ids to the last part.

## Writing rules

- Use facts, not "should" or "probably". For anything unverified write "not verified" and why.
- Check each acceptance item separately; do not write "all satisfied".
- Report failures: when a check has failing items, say which and why. Do not hide them.
- Problems unrelated to this task are reported, not fixed.
