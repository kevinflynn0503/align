import type { PlatformDiagnostics } from "@align/contracts";
import { useQuery } from "@tanstack/react-query";

import { useHostConnection } from "../host/connection.js";
import { useHost } from "../host/context.js";

export function usePlatformConnection() {
  const host = useHost();
  const connection = useHostConnection();
  const diagnostics = useQuery<PlatformDiagnostics>({
    queryKey: ["platform-diagnostics", connection.epoch],
    queryFn: () => host.platformDiagnostics!(),
    enabled: Boolean(host.platformDiagnostics),
    retry: false,
    // A machine page stays truthful as work starts or finishes in another window.
    refetchInterval: connection.status === "ready" ? 5000 : false,
  });
  return {
    connection,
    diagnostics: diagnostics.data,
    error:
      connection.reason ?? (diagnostics.error instanceof Error ? diagnostics.error.message : null),
    retry: diagnostics.refetch,
  };
}
