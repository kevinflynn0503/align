import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import type { ProjectPerson, ProjectPersonUpdateInput } from "@align/contracts";
import { useHost } from "../host/context.js";
import { useStore } from "./context.js";

/** Local contact writes share the project fence and read back the canonical contacts collection. */
export function useProjectPeopleActions() {
  const host = useHost(),
    store = useStore(),
    client = useQueryClient();
  const root = store.project?.repoRoot,
    current = useRef(root);
  current.current = root;
  const [error, setError] = useState<string | null>(null),
    [busy, setBusy] = useState(false);
  useEffect(() => {
    setError(null);
    setBusy(false);
  }, [root]);
  const run = async <T>(action: (root: string) => Promise<T>): Promise<T> => {
    if (!root) throw new Error("Project is not open");
    setBusy(true);
    setError(null);
    try {
      const result = await action(root);
      if (current.current !== root) throw new Error("Project changed");
      await client.invalidateQueries({ queryKey: ["people"] });
      if (current.current !== root) throw new Error("Project changed");
      return result;
    } catch (cause) {
      if (current.current === root)
        setError(cause instanceof Error ? cause.message : String(cause));
      throw cause;
    } finally {
      if (current.current === root) setBusy(false);
    }
  };
  return {
    busy,
    error,
    createPerson: (input: Pick<ProjectPerson, "name" | "description">) =>
      run((root) => host.createProjectPerson(input, root)),
    updatePerson: (input: ProjectPersonUpdateInput) =>
      run((root) => host.updateProjectPerson(input, root)),
  };
}
