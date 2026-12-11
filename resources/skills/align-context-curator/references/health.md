# Handling a health report

`context_health` is read-only. Item by item:

| Problem | Meaning | Proposal |
| --- | --- | --- |
| Missing file | A registered path does not exist | If you find the new location, update the path; if it was retired, archive |
| Owner node missing | The channel was renamed or deleted | Update to an existing channel, or archive |
| Duplicate path or title | The same content is registered twice | Merge: keep the one with the clearest owner and archive the other |
| Channel has more than 7 adopted documents | Channel context is too noisy and injection dilutes | Pick the ones to keep; propose demoting the rest to drafts or archiving them |
| Adopted document unverified for over 30 days | May be out of date | Compare the document against the code and write "still holds / needs update / should be archived" |
| Ignored invalid field | The registration has unrecognised content | Propose correcting the field |

Proposal format (in the project's language):

```
Problem: <one sentence>  Entry: <id or path>
Suggestion: merge / archive / update
Reason: <one sentence>
```

Combine several problems into one `task_ask` so the person answers once. Do nothing before they agree. To carry out a merge or update, change the owning document with `file_write` (with `expected`); archiving is the coordinator's `context_archive`.
