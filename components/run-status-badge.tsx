import { Badge } from "@/components/ui/badge";
import type { RunStatus } from "@/lib/runs";

const LABELS: Record<RunStatus, string> = {
  pending: "Queued",
  running: "Researching",
  done: "Done",
  failed: "Failed",
};

export function RunStatusBadge({ status }: { status: RunStatus }) {
  const variant =
    status === "failed" ? "destructive" : status === "done" ? "default" : "secondary";
  return <Badge variant={variant}>{LABELS[status]}</Badge>;
}
