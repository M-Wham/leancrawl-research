import type { ComponentProps } from "react";
import { Badge } from "@/components/ui/badge";
import type { RunStatus } from "@/lib/runs";

const LABELS: Record<RunStatus, string> = {
  pending: "Queued",
  running: "Researching",
  done: "Done",
  failed: "Failed",
};

const VARIANTS: Record<RunStatus, ComponentProps<typeof Badge>["variant"]> = {
  pending: "secondary",
  running: "secondary",
  done: "default",
  failed: "destructive",
};

export function RunStatusBadge({ status }: { status: RunStatus }) {
  return <Badge variant={VARIANTS[status]}>{LABELS[status]}</Badge>;
}
