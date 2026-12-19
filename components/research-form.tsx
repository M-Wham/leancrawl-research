"use client";

import { useActionState } from "react";
import { createRun, type ActionState } from "@/app/protected/actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { QUERY_MAX_LENGTH, QUERY_MIN_LENGTH } from "@/lib/runs";

export function ResearchForm() {
  const [state, action, pending] = useActionState<ActionState, FormData>(createRun, {});

  return (
    <form action={action} className="flex flex-col gap-2">
      <Label htmlFor="query">What should I research?</Label>
      <div className="flex gap-2">
        <Input
          id="query"
          name="query"
          required
          minLength={QUERY_MIN_LENGTH}
          maxLength={QUERY_MAX_LENGTH}
          placeholder="e.g. What changed in the latest Node.js LTS?"
          disabled={pending}
        />
        <Button type="submit" disabled={pending}>
          {pending ? "Queuing…" : "Research"}
        </Button>
      </div>
      {state.error && (
        <p role="alert" className="text-sm text-red-500">
          {state.error}
        </p>
      )}
    </form>
  );
}
