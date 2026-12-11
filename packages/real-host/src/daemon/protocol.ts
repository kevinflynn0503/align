/*
 * The shapes the agent runtime's daemon (Multica's) exchanges with its server, as far as Align uses
 * them. Source: third_party/multica/<commit>/server/internal/daemon/types.go
 * (Task, AgentData) and server/pkg/protocol/messages.go (TaskMessagePayload).
 */

export interface DaemonSkill {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  readonly content: string;
  readonly files: readonly { readonly path: string; readonly content: string }[];
}

export interface DaemonMcpConfig {
  readonly mcpServers: Readonly<Record<string, Readonly<Record<string, unknown>>>>;
}

export interface DaemonAgent {
  readonly id: string;
  readonly name: string;
  readonly instructions: string;
  readonly model: string;
  readonly thinking_level: string;
  readonly service_tier: string;
  readonly custom_env: Readonly<Record<string, string>>;
  readonly custom_args: readonly string[];
  /** null keeps the CLI's own MCP servers; an object replaces them for this task. */
  readonly mcp_config: DaemonMcpConfig | null;
  readonly skills: readonly DaemonSkill[];
  /** Skills the CLI finds on this machine that this Agent must not see. */
  readonly disabled_runtime_skills: readonly {
    readonly runtime_id: string;
    readonly provider: string;
    readonly root: string;
    readonly key: string;
    readonly name: string;
    readonly plugin?: string;
  }[];
}

export interface DaemonResource {
  readonly id: string;
  readonly resource_type: "local_directory";
  readonly resource_ref: {
    readonly local_path: string;
    readonly daemon_id: string;
    readonly execution_mode: "in_place" | "worktree";
    readonly label?: string;
  };
}

export interface DaemonTask {
  readonly id: string;
  readonly agent_id: string;
  readonly runtime_id: string;
  readonly workspace_id: string;
  readonly issue_id: "";
  readonly chat_session_id: string;
  readonly chat_message: string;
  /** Files the person attached; the agent fetches each with `attachment download <id>`. */
  readonly chat_message_attachments?: readonly {
    readonly id: string;
    readonly filename: string;
    readonly content_type?: string;
  }[];
  readonly prior_session_id?: string;
  readonly prior_work_dir?: string;
  readonly auth_token: string;
  readonly workspace_context?: string;
  readonly agent: DaemonAgent;
  readonly project_id: string;
  readonly project_title: string;
  readonly project_resources: readonly DaemonResource[];
  readonly repos: readonly never[];
}

/** One row of what the CLI did, as the daemon reports it (`TaskMessagePayload`). */
export interface TaskMessage {
  readonly seq: number;
  readonly type: "text" | "thinking" | "tool_use" | "tool_result" | "error" | string;
  readonly call_id?: string;
  readonly tool?: string;
  readonly content?: string;
  readonly input?: unknown;
  readonly output?: string;
  readonly output_truncated?: boolean;
  readonly created_at?: string;
}
