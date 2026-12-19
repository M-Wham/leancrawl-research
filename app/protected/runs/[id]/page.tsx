import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import { RunView } from "@/components/run-view";
import { createClient } from "@/lib/supabase/server";
import { RUN_COLUMNS, type ResearchRun } from "@/lib/runs";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function Run({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!UUID.test(id)) notFound();

  const supabase = await createClient();
  const { data: claims } = await supabase.auth.getClaims();
  if (!claims?.claims) redirect("/auth/login");

  // RLS returns nothing for another user's run, which shows as not found.
  const { data: run } = await supabase
    .from("research_runs")
    .select(RUN_COLUMNS)
    .eq("id", id)
    .maybeSingle()
    .overrideTypes<ResearchRun, { merge: false }>();
  if (!run) notFound();

  return <RunView initial={run} />;
}

export default function RunPage({ params }: { params: Promise<{ id: string }> }) {
  return (
    <div className="flex w-full flex-col gap-6">
      <Link href="/protected" className="text-sm text-muted-foreground hover:underline">
        ← All research
      </Link>
      <Suspense fallback={<p className="text-sm text-muted-foreground">Loading…</p>}>
        <Run params={params} />
      </Suspense>
    </div>
  );
}
