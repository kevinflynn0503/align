import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type {
  SkillAddInput,
  SkillApplyUpdateResult,
  SkillFile,
  SkillRollbackResult,
  SkillUpdatePreview,
  SkillUpdatePreviewInput,
  ApplySkillUpdateInput,
  SkillRollbackInput,
  SkillRemoveInput,
  SkillFileInput,
  SkillLibraryEntry,
} from "@align/contracts";
import { useHost } from "../../host/context.js";
import { useStore } from "../context.js";
import { msg } from "../../lib/i18n.js";
import type { SkillLibrary } from "@align/contracts";

export function useSkillCatalog(selected: readonly string[] = []) {
  const host = useHost();
  const root = useStore().project?.repoRoot;
  return useQuery({
    queryKey: ["skills", root, [...selected].sort()],
    queryFn: () => host.skillCatalog({ expectedRepoRoot: root!, selected }),
    enabled: Boolean(root),
  });
}

export function useSkillLibrary() {
  const host = useHost();
  return useQuery<SkillLibrary>({
    queryKey: ["skill-library"],
    queryFn: async () => (host.skillLibrary ? host.skillLibrary() : { items: [] }),
  });
}

export function useSkillLibraryActions() {
  const host = useHost();
  const client = useQueryClient();
  const root = useStore().project?.repoRoot;
  const assertProject = async () => {
    if (!root || (await host.project())?.repoRoot !== root)
      throw new Error(msg("项目或工作已切换"));
    return root;
  };
  const readBack = async (item: SkillLibraryEntry) => {
    if (!host.skillLibrary) throw new Error(msg("当前 Host 不支持 Skill 用户库"));
    const snapshot = await host.skillLibrary();
    const current = snapshot.items.find((entry) => entry.name === item.name);
    if (
      !current ||
      (current.lock.revision ?? current.lock.sha) !== (item.lock.revision ?? item.lock.sha)
    )
      throw new Error(msg("未能读回 Skill 版本，请刷新后重试。"));
    client.setQueryData(["skill-library"], snapshot);
    return current;
  };
  const invalidateSkillQueries = () => {
    void client.invalidateQueries({ queryKey: ["skill-library"] });
    void client.invalidateQueries({ queryKey: ["skills"] });
  };
  const add = useMutation({
    mutationFn: async (source: SkillAddInput) => {
      if (!host.addSkill) throw new Error(msg("当前 Host 不支持 Skill 用户库"));
      const result = await host.addSkill(source);
      return { ...result, item: await readBack(result.item) };
    },
    onSuccess: invalidateSkillQueries,
  });
  const remove = useMutation({
    mutationFn: async (input: string | SkillRemoveInput) => {
      if (!host.removeSkill) throw new Error(msg("当前 Host 不支持 Skill 用户库"));
      return host.removeSkill(typeof input === "string" ? { name: input } : input);
    },
    onSuccess: invalidateSkillQueries,
  });
  const preview = useMutation<SkillUpdatePreview, Error, SkillUpdatePreviewInput>({
    mutationFn: async (input) => {
      if (!host.previewSkillUpdate) throw new Error(msg("当前 Host 不支持 Skill 更新"));
      return host.previewSkillUpdate(input);
    },
  });
  const apply = useMutation<SkillApplyUpdateResult, Error, ApplySkillUpdateInput>({
    mutationFn: async (input) => {
      if (!host.applySkillUpdate) throw new Error(msg("当前 Host 不支持 Skill 更新"));
      const result = await host.applySkillUpdate(input);
      return { ...result, item: await readBack(result.item) };
    },
    onSuccess: invalidateSkillQueries,
  });
  const rollback = useMutation<SkillRollbackResult, Error, SkillRollbackInput>({
    mutationFn: async (input) => {
      if (!host.rollbackSkill) throw new Error(msg("当前 Host 不支持 Skill 回滚"));
      const result = await host.rollbackSkill(input);
      return { ...result, item: await readBack(result.item) };
    },
    onSuccess: invalidateSkillQueries,
  });
  const file = useMutation<SkillFile, Error, SkillFileInput>({
    mutationFn: async (input) => {
      if (!host.skillFile) throw new Error(msg("当前 Host 不支持 Skill 文件读取"));
      return host.skillFile(input);
    },
  });
  const bind = useMutation<void, Error, { name: string; sha: string; agentId: string }>({
    mutationFn: async ({ name, sha, agentId }) => {
      if (!host.agents || !host.updateAgent)
        throw new Error(msg("当前 Host 不支持 Agent Skill 绑定"));
      await assertProject();
      const agent = (await host.agents()).find((entry) => entry.id === agentId);
      await assertProject();
      if (!agent) throw new Error(msg("找不到这个 Agent"));
      const skills = (agent.skills ?? []).filter(
        (skill) => !skill.startsWith(`lib:${name}@`) && skill !== `lib:${name}`,
      );
      const reference = `lib:${name}@${sha}`;
      await host.updateAgent(agentId, { skills: [...skills, reference] }, await assertProject());
      const readback = (await host.agents()).find((entry) => entry.id === agentId);
      await assertProject();
      if (!readback?.skills?.includes(reference)) throw new Error(msg("项目或工作已切换"));
    },
    onSuccess: () => {
      invalidateSkillQueries();
      void client.invalidateQueries({ queryKey: ["agents"] });
    },
  });
  return {
    add,
    remove,
    preview,
    apply,
    rollback,
    file,
    bind,
    pickArchive: async () => host.pickSkillArchive?.() ?? null,
  };
}

export function useSkillFile(input: SkillFileInput | null) {
  const host = useHost();
  return useQuery({
    queryKey: ["skill-file", input],
    enabled: Boolean(input),
    queryFn: async () => {
      if (!host.skillFile || !input) throw new Error(msg("当前 Host 不支持 Skill 文件读取"));
      return host.skillFile(input);
    },
  });
}
export function useRuntimeSkills(runtimeId: string | null) {
  const host = useHost(),
    root = useStore().project?.repoRoot;
  return useQuery({
    queryKey: ["native-skills", root, runtimeId],
    enabled: Boolean(root && runtimeId),
    retry: false,
    queryFn: async () => {
      if (!host.runtimeSkills || !root || !runtimeId)
        throw new Error(msg("当前 Host 不支持原生 Skill 发现"));
      return host.runtimeSkills({ runtimeId, expectedRepoRoot: root });
    },
  });
}

export interface SkillEditorDraft {
  baseRevision: string;
  changes: Record<
    string,
    { op: "put"; path: string; content: string } | { op: "delete"; path: string }
  >;
}
/** User-library drafts survive tab/navigation changes, isolated to this Host's query client. */
export function useSkillEditorDraft(name: string, revision: string) {
  const client = useQueryClient(),
    key = useMemo(() => ["skill-editor-draft", name], [name]);
  const [draft, setDraft] = useState<SkillEditorDraft>(
    () => client.getQueryData<SkillEditorDraft>(key) ?? { baseRevision: revision, changes: {} },
  );
  useEffect(() => {
    client.setQueryData(key, draft);
  }, [draft, client, key]);
  return { draft, setDraft };
}
