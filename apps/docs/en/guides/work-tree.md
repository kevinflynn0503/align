# Work tree

The work tree is the list of everything to do in a channel. It is the first tab on the channel page.

## Create work

1. In the work tree, press Enter, type a title, and press Enter again. This creates a row in place.
2. Open the row to get the centered **work detail**.
3. In the detail, write the body and acceptance checklist, and pick status, owner and dependencies.

You can also ask the coordinator to propose work; see [Coordinator chat and proposals](/en/guides/coordinator).

## Work detail

Opening any work from the tree, the node graph, the blackboard or a chat card shows the same detail view. Press `Esc` to go back.

| Area | Content |
| --- | --- |
| Left column | Title and Markdown body, edited in place and saved automatically. Below: the acceptance checklist, child progress and an activity timeline |
| Right column | Properties: status, owner, priority, dependencies, queue state. Click a row to choose in place. The column can collapse |

There is no separate edit form.

## Row actions

- Click the status dot to change status.
- Click the owner avatar to change the owner.
- Tasks with dependencies show a queued or dependency badge.
- A new child must follow the parent rules of its [node type](/en/concepts#work-tree-and-node-types).

## Project-level views

Click the project name in the sidebar to open the project cockpit. It has four views:

| View | Shows |
| --- | --- |
| Overview | Active channels, work in progress and queued, recent activity |
| Node graph | Three zoom levels: far shows channels, middle shows nodes and dependency lines, near shows each node's executor and run state |
| PRs and branches | Branch graph, file diffs, candidate code review |
| Project context | Project-wide shared documents |

## Where it is stored

The work tree is saved in `.work/nodes.yaml`. You can edit it in an editor or in the UI. It is one copy of the data.
