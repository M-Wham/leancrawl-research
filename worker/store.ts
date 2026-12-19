import type { SupabaseClient } from "@supabase/supabase-js";
import type { ClaimedRun, RunStore, RunUpdate } from "./runner";

/** RunStore on Supabase. Needs a service-role client: users cannot claim or update runs. */
export class SupabaseRunStore implements RunStore {
  constructor(private db: SupabaseClient) {}

  async claim(): Promise<ClaimedRun | null> {
    const { data, error } = await this.db.rpc("claim_research_run");
    if (error) throw new Error(`claim_research_run: ${error.message}`);
    return (data as ClaimedRun[] | null)?.[0] ?? null;
  }

  async finish(id: string, update: RunUpdate): Promise<boolean> {
    // Only a run that is still `running`: never overwrite a run a sweep already failed.
    const { data, error } = await this.db
      .from("research_runs")
      .update(update)
      .eq("id", id)
      .eq("status", "running")
      .select("id");
    if (error) throw new Error(`finish run ${id}: ${error.message}`);
    return (data?.length ?? 0) > 0;
  }

  async expireStale(): Promise<number> {
    const { data, error } = await this.db.rpc("expire_stale_runs");
    if (error) throw new Error(`expire_stale_runs: ${error.message}`);
    return (data as number | null) ?? 0;
  }
}
