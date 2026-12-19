"use client";

import { useActionState } from "react";
import { saveQuery, type ActionState } from "@/app/protected/actions";
import { Button } from "@/components/ui/button";
import { SCHEDULES } from "@/lib/runs";

/** "Repeat this research" control shown under a finished run. */
export function ScheduleForm({ query }: { query: string }) {
  const [state, action, pending] = useActionState<ActionState, FormData>(saveQuery, {});

  if (state.saved) {
    return <p className="text-sm text-muted-foreground">Scheduled. New runs appear in your history.</p>;
  }
  return (
    <form action={action} className="flex flex-wrap items-center gap-2 text-sm">
      <input type="hidden" name="query" value={query} />
      <label htmlFor="schedule">Repeat this research</label>
      <select
        id="schedule"
        name="schedule"
        defaultValue="weekly"
        className="h-9 rounded-md border bg-transparent px-2"
        disabled={pending}
      >
        {SCHEDULES.map((s) => (
          <option key={s} value={s}>
            {s}
          </option>
        ))}
      </select>
      <Button type="submit" size="sm" variant="outline" disabled={pending}>
        {pending ? "Saving…" : "Schedule"}
      </Button>
      {state.error && (
        <p role="alert" className="w-full text-red-500">
          {state.error}
        </p>
      )}
    </form>
  );
}
