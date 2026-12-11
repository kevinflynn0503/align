import { MockHost } from "@align/mock";
import { fireEvent, render, screen } from "@testing-library/react";
import { MotionGlobalConfig } from "motion/react";
import { afterEach, expect, it } from "vitest";

import { Workbench } from "../../index.js";

MotionGlobalConfig.skipAnimations = true;

let host: MockHost;
afterEach(() => host?.dispose());

it("keeps draft context folded until it is opened, and adopted context stays in view", async () => {
  localStorage.clear();
  host = new MockHost({ tickMs: 0 });
  render(<Workbench host={host} />);
  await screen.findByRole("complementary", { name: "项目导航" });
  fireEvent.click(await screen.findByRole("button", { name: /^上下文/ }));
  await screen.findByRole("button", { name: "captcha.md" });

  expect(screen.queryByRole("button", { name: "登录与账户 · 备忘" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: /^草稿/ }));
  expect(await screen.findByRole("button", { name: "登录与账户 · 备忘" })).toBeTruthy();
});
