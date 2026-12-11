import type { Annotation, Table, TableRow } from "@align/contracts";
import { defaultTables, normalizeRowValues } from "@align/contracts";

import { projectRows } from "./records.js";
import type { MockState } from "./state.js";
import { workTable } from "./work-types.js";

const minutesAgo = (m: number) => new Date(Date.now() - m * 60_000).toISOString();

type Cells = { readonly [key: string]: string };

const requirementRows: readonly [string, Cells, number][] = [
  [
    "R-1",
    {
      title: "登录失败 3 次后出现图形验证码",
      status: "in_progress",
      area: "captcha",
      assignee: "agent:bob",
      desc: "登录页连续错误 3 次后要求图形验证码；单元测试覆盖生成与校验。",
      task: "t-captcha-img",
      source: "产品",
      priority: "高",
    },
    12,
  ],
  [
    "R-2",
    {
      title: "支持短信验证码登录",
      status: "ready",
      area: "captcha",
      desc: "支持国内号码；60 秒限流；测试覆盖限流。",
      source: "销售",
      priority: "中",
    },
    180,
  ],
  [
    "R-3",
    {
      title: "记住窗口位置与大小",
      status: "done",
      area: "shell",
      assignee: "agent:bob",
      desc: "重启后窗口回到上次的位置与尺寸；多显示器下不越界。",
      task: "t-window-bounds",
      source: "用户反馈",
      priority: "低",
    },
    120,
  ],
  [
    "R-4",
    {
      title: "支持第三方 OAuth 登录（微信 / GitHub）",
      status: "draft",
      area: "auth",
      desc: "首期只做微信与 GitHub；账号绑定走已有会话；不含企业 SSO。",
      source: "销售",
      priority: "中",
    },
    45,
  ],
];

const bugRows: readonly [string, Cells, number][] = [
  [
    "B-1",
    {
      title: "深色主题冷启动首帧闪白",
      status: "ready",
      area: "shell",
      desc: "macOS 深色模式下冷启动第一帧为白色，约 200ms。",
      task: "t-theme-flash",
      severity: "P2",
      reporter: "小林",
    },
    300,
  ],
  [
    "B-2",
    {
      title: "密码重置链接过期后仍可打开",
      status: "blocked",
      area: "auth",
      assignee: "agent:cy",
      desc: "15 分钟后点击重置链接仍进入改密码页；应提示重新发送。",
      task: "t-pwd-timeout",
      severity: "P1",
      reporter: "QA · 王",
    },
    60,
  ],
  [
    "B-3",
    {
      title: "M1 冷启动耗时超过 3 秒",
      status: "draft",
      area: "perf",
      desc: "5 次冷启动平均 3.4s；Activity Monitor 显示主进程阻塞在读取 window-state。",
      severity: "P1",
      reporter: "用户反馈",
    },
    30,
  ],
];

const annotations: Annotation[] = [
  {
    id: "ann-auth-ttl",
    path: ".work/decisions/auth.md",
    quote: "密码重置链接 15 分钟过期",
    comment: "和短信验证码的 60 秒限流一起写进验收条件，避免两处口径不一致。",
    author: "human",
    createdAt: minutesAgo(200),
    taskId: null,
  },
  {
    id: "ann-auth-ratelimit",
    path: ".work/notes/auth.md",
    quote: "登录失败计数按 IP+账号联合键",
    comment: "NAT 出口共用 IP 时会误伤同一公司的用户，建议加上设备指纹再判定。",
    author: "ada",
    createdAt: minutesAgo(40),
    taskId: "t-captcha-img",
  },
];

function withRows(table: Table, rows: readonly [string, Cells, number][]): Table {
  return {
    ...table,
    rows: rows.map(([id, cells, ago]): TableRow => ({
      id,
      values: normalizeRowValues(table.columns, cells),
      updatedAt: minutesAgo(ago),
    })),
  };
}

/** 需求 / 缺陷 pools — each row also a node of the tree — and two file annotations that match seed.ts. */
export function seedRecords(state: MockState): void {
  for (const table of defaultTables()) {
    const rows = table.id === "requirements" ? requirementRows : bugRows;
    state.tables.set(table.id, withRows(workTable(table), rows));
    projectRows(state, table.id);
  }
  for (const a of annotations) state.annotations.set(a.id, a);
}

export const seedRecordIds = {
  tables: ["requirements", "bugs"],
  requirementRows: ["R-1", "R-2", "R-3", "R-4"],
  bugRows: ["B-1", "B-2", "B-3"],
  /** A requirement not yet linked to a Task. */
  unlinkedRow: "R-4",
  annotations: ["ann-auth-ttl", "ann-auth-ratelimit"],
} as const;
