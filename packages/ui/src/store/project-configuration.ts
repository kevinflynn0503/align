import { useQuery } from "@tanstack/react-query";
import { useHost } from "../host/context.js";

/** Available before a repository exists; preview never creates .work. */
export function useProjectTemplates() {
  const host = useHost();
  return useQuery({
    queryKey: ["project-templates"],
    queryFn: () => host.projectTemplates!(),
    enabled: Boolean(host.projectTemplates),
  });
}
