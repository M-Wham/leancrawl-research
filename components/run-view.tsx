"use client";

import { useEffect, useState } from "react";
import { RunStatusBadge } from "@/components/run-status-badge";
import { ScheduleForm } from "@/components/schedule-form";
import { createClient } from "@/lib/supabase/client";
import { isActive, isHttpUrl, RUN_COLUMNS, type ResearchRun } from "@/lib/runs";

/** Backup for missed Realtime events (e.g. a websocket that drops). */
const POLL_MS = 15_000;

/**
 * Shows a run and, while it is queued or running, follows it over Realtime.
 * A change can land before the channel is subscribed, so the row is re-read
 * once subscribed, and polled slowly as a backup while the run is active.
 */
export function RunView({ initial }: { initial: ResearchRun }) {
  const [run, setRun] = useState(initial);
  const active = isActive(run.status);

  useEffect(() => {
    if (!active) return;
    const supabase = createClient();
    let cancelled = false;
    const refetch = async () => {
      const { data } = await supabase
        .from("research_runs")
        .select(RUN_COLUMNS)
        .eq("id", run.id)
        .maybeSingle()
        .overrideTypes<ResearchRun, { merge: false }>();
      if (data && !cancelled) setRun(data);
    };
    const poll = setInterval(refetch, POLL_MS);
    const channel = supabase
      .channel(`run-${run.id}`)
      .on(
        "postgres_changes",
        { event: "UPDATE", schema: "public", table: "research_runs", filter: `id=eq.${run.id}` },
        (payload) => setRun((prev) => ({ ...prev, ...(payload.new as Partial<ResearchRun>) })),
      )
      .subscribe((status) => {
        if (status === "SUBSCRIBED") void refetch();
      });
    return () => {
      cancelled = true;
      clearInterval(poll);
      void supabase.removeChannel(channel);
    };
  }, [active, run.id]);

  return (
    <article className="flex flex-col gap-6">
      <header className="flex flex-col gap-2">
        <div className="flex items-center gap-3">
          <RunStatusBadge status={run.status} />
          <span className="text-xs text-muted-foreground">
            {new Date(run.created_at).toLocaleString("en-GB")}
          </span>
        </div>
        <h1 className="text-2xl font-bold">{run.query}</h1>
      </header>

      {active && (
        <p className="text-sm text-muted-foreground">
          {run.status === "pending"
            ? "Queued. This page updates when the worker picks it up."
            : "Searching and reading pages. This usually takes under a minute."}
        </p>
      )}

      {run.status === "failed" && (
        <p role="alert" className="rounded-md border border-red-500/40 p-3 text-sm text-red-500">
          {run.error ?? "The run failed."}
        </p>
      )}

      {run.summary && <p className="whitespace-pre-wrap leading-relaxed">{run.summary}</p>}

      {run.sources.length > 0 && (
        <section className="flex flex-col gap-2">
          <h2 className="text-lg font-semibold">Sources</h2>
          <ol className="flex list-decimal flex-col gap-2 pl-5 text-sm">
            {run.sources.map((s) => (
              <li key={s.url}>
                {/* Only http(s) becomes a link: never a javascript: or data: URL. */}
                {isHttpUrl(s.url) ? (
                  <a href={s.url} target="_blank" rel="noreferrer nofollow" className="font-medium hover:underline">
                    {s.title || s.url}
                  </a>
                ) : (
                  <span className="font-medium">{s.title || s.url}</span>
                )}
                <span className="text-muted-foreground"> — {s.note}</span>
              </li>
            ))}
          </ol>
        </section>
      )}

      {run.status === "done" && <ScheduleForm query={run.query} />}

      {!active && (
        <footer className="text-xs text-muted-foreground">
          {run.tool_calls} tool calls · {(run.input_tokens ?? 0).toLocaleString()} input /{" "}
          {(run.output_tokens ?? 0).toLocaleString()} output tokens
        </footer>
      )}
    </article>
  );
}
