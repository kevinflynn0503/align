# 派发与工作树隔离

派发是让某个 Agent 开始做一项任务。

## 怎么派发

| 方式 | 说明 |
| --- | --- |
| 手动 | 在任务上点运行按钮，或按节点批量派发 |
| 总负责 | 你要求做事时，总负责调用 `task_dispatch` |

目前没有自动派发。依赖没完成的任务不会开始。

## 一次运行里发生什么

```mermaid
sequenceDiagram
  participant 你
  participant Host as Align Host
  participant A as Agent CLI
  你->>Host: 派发任务
  Host->>Host: 建工作树，分支 agent/任务名
  Host->>Host: 执行 setup 命令
  Host->>A: 启动 CLI，注入技能和 align MCP
  A->>Host: task_get 读简报
  A->>Host: board_claim / task_progress
  A-->>你: 权限请求 / task_ask 出现在待我处理
  A->>Host: task_done
  Host->>Host: 收集候选提交，跑检查
  Host-->>你: 任务进入待评审
```

1. **建工作树**：每个任务一个独立的 git 工作树，分支 `agent/<任务>`。写代码的任务默认如此，合并后自动回收。
2. **setup**：执行项目里配置的准备命令（比如安装依赖）。
3. **注入**：把角色技能和 `align` MCP 通过运行目录和环境变量交给 CLI。
4. **执行**：Agent 读简报和验收条件，边做边汇报。
5. **收尾**：生成候选提交（不含 `.work/`），同步目标分支，跑项目检查。

Agent 不自己提交也不自己推送。

## 并行上限

| 上限 | 默认 | 在哪改 |
| --- | --- | --- |
| 每个仓库同时运行 | 4 | `.work/project.yaml` 的 `maxParallelRuns` |
| 每个 Agent 同时运行 | 1 | Agent 档案的 `maxConcurrent` |

超过上限的任务排队，不会丢。

## project.yaml 里常用的设置

| 键 | 含义 |
| --- | --- |
| `checks` | 项目检查命令。全部通过后 Agent 才能声明完成 |
| `setup` | 工作树创建后执行的准备命令 |
| `baseBranch` | 目标分支 |
| `mergeStrategy` | `ff`、`merge` 或 `squash` |
| `maxParallelRuns` | 每仓库并行上限，默认 4 |
| `turnIdleTimeoutMin` | 一轮空闲多久算超时，默认 30 分钟 |
| `runMaxHours` | 一次运行最长时间，默认 4 小时 |
| `defaultProvider` | 默认 CLI |
| `coordinatorId` | 总负责的 Agent id |

## 权限

每个 Agent 档案可以选权限模式。不同 CLI 的名字不同，Align 把它们归成四类：只读、写前询问、自动接受编辑、完全访问。ACP 类 CLI 的模式由 CLI 自己在会话里给出。

Agent 请求权限时，请求出现在**待我处理**。你选允许一次、总是允许或拒绝。
