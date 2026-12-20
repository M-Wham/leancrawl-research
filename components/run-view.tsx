"use client";

import { useEffect, useState } from "react";
import Markdown, { type Components } from "react-markdown";
import { RunStatusBadge } from "@/components/run-status-badge";
import { ScheduleForm } from "@/components/schedule-form";
import { createClient } from "@/lib/supabase/client";
import { getRun, isActive, isHttpUrl, type ResearchRun } from "@/lib/runs";
import { formatDateTime } from "@/lib/utils";

/** Tailwind styles for the agent's markdown summary. Images are not rendered. */
const MARKDOWN_COMPONENTS: Components = {
  p: (props) => <p {...props} />,
  ul: (props) => <ul className="flex list-disc flex-col gap-1 pl-5" {...props} />,
  ol: (props) => <ol className="flex list-decimal flex-col gap-1 pl-5" {...props} />,
  li: (props) => <li className="[&>ul]:mt-1" {...props} />,
  strong: (props) => <strong className="font-semibold" {...props} />,
  h1: (props) => <h3 className="mt-2 text-lg font-semibold" {...props} />,
  h2: (props) => <h3 className="mt-2 text-lg font-semibold" {...props} />,
  h3: (props) => <h3 className="mt-2 font-semibold" {...props} />,
  code: (props) => <code className="rounded bg-muted px-1 py-0.5 font-mono text-[0.9em]" {...props} />,
  a: (props) => <a target="_blank" rel="noreferrer nofollow" className="underline" {...props} />,
  img: () => null,
};

/** Polled while the run is active, in case a Realtime event never arrives. */
const POLL_MS = 5_000;

/**
 * Shows a run and, while it is queued or running, follows it over Realtime.
 * Realtime applies RLS with the user's token, so the token is passed before
 * subscribing. The row is also re-read once subscribed and polled while
 * active: a missed event can then delay the page by seconds, never forever.
 */
export function RunView({ initial }: { initial: ResearchRun }) {
  const [run, setRun] = useState(initial);
  const active = isActive(run.status);

  useEffect(() => {
    if (!active) return;
    const supabase = createClient();
    let cancelled = false;
    let channel: ReturnType<typeof supabase.channel> | undefined;
    const refetch = async () => {
      const latest = await getRun(supabase, run.id);
      if (latest && !cancelled) setRun(latest);
    };
    const poll = setInterval(refetch, POLL_MS);

    void (async () => {
      await supabase.realtime.setAuth();
      if (cancelled) return;
      channel = supabase
        .channel(`run-${run.id}`)
        .on(
          "postgres_changes",
          { event: "UPDATE", schema: "public", table: "research_runs", filter: `id=eq.${run.id}` },
          (payload) => setRun((prev) => ({ ...prev, ...(payload.new as Partial<ResearchRun>) })),
        )
        .subscribe((status) => {
          if (status === "SUBSCRIBED") void refetch();
        });
    })();

    return () => {
      cancelled = true;
      clearInterval(poll);
      if (channel) void supabase.removeChannel(channel);
    };
  }, [active, run.id]);

  return (
    <article className="flex flex-col gap-6">
      <header className="flex flex-col gap-2">
        <div className="flex items-center gap-3">
          <RunStatusBadge status={run.status} />
          <span className="text-xs text-muted-foreground">
            {formatDateTime(run.created_at)}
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

      {run.summary && (
        <div className="flex flex-col gap-3 leading-relaxed">
          {/* No raw HTML (react-markdown's default), and only http(s) links. */}
          <Markdown
            urlTransform={(url) => (isHttpUrl(url) ? url : "")}
            components={MARKDOWN_COMPONENTS}
          >
            {run.summary}
          </Markdown>
        </div>
      )}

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
