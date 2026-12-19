"use client";

import { useActionState } from "react";
import { saveQuery, type CreateRunState } from "@/app/protected/actions";
import { Button } from "@/components/ui/button";

/** "Repeat this research" control shown under a finished run. */
export function ScheduleForm({ query }: { query: string }) {
  const [state, action, pending] = useActionState<CreateRunState, FormData>(saveQuery, {});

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
        <option value="daily">daily</option>
        <option value="weekly">weekly</option>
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
