import { MockHost, STRESS } from "@align/mock";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MotionGlobalConfig } from "motion/react";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";

import { Workbench } from "../../index.js";

/* Card profiles open one canonical detail; complete paged history is owned by its Work tab. */

let host: MockHost;

beforeAll(() => (MotionGlobalConfig.skipAnimations = true));
afterAll(() => (MotionGlobalConfig.skipAnimations = false));
afterEach(() => host?.dispose());

const card = (name: string) => within(screen.getByText(name).closest("article")!);

const sessionRows = () =>
  within(screen.getByRole("region", { name: "运行" })).getAllByRole("button", {
    name: /^(?!打开工作$|停止执行$).+/,
  });
async function openHistory() {
  fireEvent.click(card("Sable").getByRole("button", { name: "Sable" }));
  fireEvent.click(await screen.findByRole("tab", { name: "工作" }));
  await waitFor(() => expect(sessionRows()).toHaveLength(20));
}

async function boot() {
  localStorage.clear();
  host = new MockHost({ tickMs: 0, stress: true });
  render(<Workbench host={host} />);
  await screen.findByRole("complementary", { name: "项目导航" });
  fireEvent.click(screen.getByRole("button", { name: /^Agents/ }));
  await screen.findByRole("heading", { name: "小队" });
}

describe("an Agent's session list", () => {
  it("opens bounded history from the member profile and fetches more only on request", async () => {
    await boot();
    await openHistory();
    fireEvent.click(screen.getByRole("button", { name: "显示更多" }));
    await waitFor(() => expect(sessionRows()).toHaveLength(STRESS.sessions));
  });

  it("opens a conversation from the complete Work history", async () => {
    await boot();
    await openHistory();
    fireEvent.click(sessionRows()[0]!);
    const drawer = within(await screen.findByRole("complementary", { name: "运行详情" }));
    expect(drawer.getByRole("button", { name: "会话" }).getAttribute("aria-pressed")).toBe("true");
  });

  it("shows every Agent of the roster, archived ones excepted", async () => {
    await boot();
    const roster = screen.getAllByRole("article");
    expect(roster).toHaveLength(STRESS.agents - STRESS.archivedAgents);
  });
});
