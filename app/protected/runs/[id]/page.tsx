import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { RunView } from "@/components/run-view";
import { z } from "zod";
import { createAuthedClient } from "@/lib/supabase/server";
import { getRun } from "@/lib/runs";

async function Run({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();

  const supabase = await createAuthedClient();
  // RLS returns nothing for another user's run, which shows as not found.
  const run = await getRun(supabase, id);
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
