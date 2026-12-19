import Link from "next/link";
import { Suspense } from "react";
import { deleteSavedQuery } from "@/app/protected/actions";
import { ResearchForm } from "@/components/research-form";
import { RunStatusBadge } from "@/components/run-status-badge";
import { createAuthedClient } from "@/lib/supabase/server";
import type { ResearchRun, SavedQuery } from "@/lib/runs";
import { formatDate, formatDateTime } from "@/lib/utils";

async function RunHistory() {
  const supabase = await createAuthedClient();

  const { data: runs, error } = await supabase
    .from("research_runs")
    .select("id, query, status, created_at")
    .order("created_at", { ascending: false })
    .limit(25)
    .overrideTypes<Pick<ResearchRun, "id" | "query" | "status" | "created_at">[], { merge: false }>();

  if (error) return <p className="text-sm text-red-500">Could not load your runs.</p>;
  if (!runs?.length) {
    return <p className="text-sm text-muted-foreground">No research yet. Ask something above.</p>;
  }

  return (
    <ul className="flex flex-col divide-y rounded-md border">
      {runs.map((run) => (
        <li key={run.id}>
          <Link
            href={`/protected/runs/${run.id}`}
            className="flex items-center justify-between gap-4 p-3 hover:bg-accent"
          >
            <span className="truncate">{run.query}</span>
            <span className="flex shrink-0 items-center gap-3 text-xs text-muted-foreground">
              {formatDateTime(run.created_at)}
              <RunStatusBadge status={run.status} />
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

async function SavedQueries() {
  const supabase = await createAuthedClient();
  const { data: saved } = await supabase
    .from("saved_queries")
    .select("id, query, schedule, last_queued_at")
    .order("created_at")
    .overrideTypes<SavedQuery[], { merge: false }>();
  if (!saved?.length) return null;

  return (
    <section className="flex flex-col gap-3">
      <h2 className="text-xl font-bold">Scheduled</h2>
      <ul className="flex flex-col divide-y rounded-md border text-sm">
        {saved.map((s) => (
          <li key={s.id} className="flex items-center justify-between gap-4 p-3">
            <span className="truncate">{s.query}</span>
            <span className="flex shrink-0 items-center gap-3 text-xs text-muted-foreground">
              {s.schedule}
              {s.last_queued_at && ` · last ${formatDate(s.last_queued_at)}`}
              <form action={deleteSavedQuery}>
                <input type="hidden" name="id" value={s.id} />
                <button type="submit" className="hover:text-red-500 hover:underline">
                  Remove
                </button>
              </form>
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

export default function ProtectedPage() {
  return (
    <div className="flex w-full flex-col gap-10">
      <ResearchForm />
      <Suspense>
        <SavedQueries />
      </Suspense>
      <section className="flex flex-col gap-3">
        <h2 className="text-xl font-bold">Your research</h2>
        <Suspense fallback={<p className="text-sm text-muted-foreground">Loading…</p>}>
          <RunHistory />
        </Suspense>
      </section>
    </div>
  );
}
