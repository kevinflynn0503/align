# Attachments

An attachment is a file the person adds to a conversation or task (screenshot, design, log), or a file you hand back to them. It is not in the repository. It moves through the attachment command that the runtime's own instructions name. Use that name exactly; do not invent or guess one, and note it is not `align`.

## Receiving

1. Find the attachment id and file name in the task's or conversation's `file` events.
2. Fetch it with the runtime's download command (metadata first, then content). If the environment has no such command, call `doctor` to check the connection. If it is still unavailable, say with `task_ask` that the attachment could not be read. Never guess its content from the file name.
3. Look at images and PDFs properly before relying on them. When you cite one, give the file name and what you actually saw.
4. An attachment belongs to its conversation. Do not make its path a long-term dependency in code or documents. To keep it, ask the person to put it under `.work/assets/` or register it as context.

## Delivering

1. Upload only what the person needs: reports, screenshots, exported data. Source changes travel as the candidate commit, never as attachments.
2. Upload with the runtime's upload command, then name the file and its purpose in the `task_done` summary.
3. Before uploading, check the content: no secrets, tokens, personal data or absolute local paths.
4. Files have a size limit. Compress or split large ones and say so in the summary.
