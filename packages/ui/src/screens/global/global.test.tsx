import type { GlobalMemoryItem } from "@align/contracts";
import { MantineProvider } from "@mantine/core";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";

import { GlobalMemoriesScreen } from "./index.js";

afterEach(cleanup);

const MEMORIES: readonly GlobalMemoryItem[] = [
  {
    id: "m-1",
    title: "幂等键约定",
    body: "写接口必须携带 Idempotency-Key。",
    channelTag: "后端",
    updatedAt: "2026-12-06T00:00:00.000Z",
  },
  {
    id: "m-2",
    title: "零阴影卡片规范",
    body: "统一使用 1px border-line-1。",
    channelTag: "前端",
    updatedAt: "2026-12-06T00:00:00.000Z",
  },
];

test("filters global memories by #频道 tag, and creates new items", async () => {
  const onSaveMemory = vi.fn();
  const onRemoveMemory = vi.fn();
  render(
    <MantineProvider>
      <GlobalMemoriesScreen
        memories={MEMORIES}
        onSaveMemory={onSaveMemory}
        onRemoveMemory={onRemoveMemory}
      />
    </MantineProvider>,
  );

  fireEvent.click(screen.getAllByRole("button", { name: "后端" })[0]!);
  expect(screen.getByText("幂等键约定")).toBeTruthy();
  expect(screen.queryByText("零阴影卡片规范")).toBeNull();

  fireEvent.click(screen.getByRole("button", { name: "新建记忆" }));
  fireEvent.change(await screen.findByRole("textbox", { name: "记忆标题" }), {
    target: { value: "协议安全守卫" },
  });
  fireEvent.change(screen.getByRole("textbox", { name: "记忆内容" }), {
    target: { value: "禁止符号链接越界" },
  });
  fireEvent.click(screen.getByRole("button", { name: "保存记忆" }));
  expect(onSaveMemory).toHaveBeenCalledWith(
    expect.objectContaining({
      title: "协议安全守卫",
      body: "禁止符号链接越界",
      channelTag: "后端",
    }),
  );
});
