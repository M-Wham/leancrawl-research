"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { QUERY_MAX_LENGTH } from "@/lib/runs";

export interface CreateRunState {
  error?: string;
  saved?: boolean;
}

const querySchema = z
  .string()
  .trim()
  .min(3, "Enter a question of at least 3 characters.")
  .max(QUERY_MAX_LENGTH, `Keep it under ${QUERY_MAX_LENGTH} characters.`);

/** Queues a research run. The homelab worker picks it up. */
export async function createRun(
  _prev: CreateRunState,
  formData: FormData,
): Promise<CreateRunState> {
  const parsed = querySchema.safeParse(formData.get("query"));
  if (!parsed.success) return { error: parsed.error.issues[0].message };

  const supabase = await createClient();
  const { data: claims } = await supabase.auth.getClaims();
  if (!claims?.claims) redirect("/auth/login");

  const { data, error } = await supabase
    .from("research_runs")
    .insert({ query: parsed.data })
    .select("id")
    .single();

  if (error) {
    // Usage limits come from the insert trigger with a readable message.
    if (error.hint?.startsWith("limit_")) return { error: error.message };
    console.error("createRun:", error);
    return { error: "Could not queue the run. Try again." };
  }
  redirect(`/protected/runs/${data.id}`);
}

const scheduleSchema = z.enum(["daily", "weekly"]);

/** Saves a query to re-run on a schedule (queued hourly by n8n). */
export async function saveQuery(
  _prev: CreateRunState,
  formData: FormData,
): Promise<CreateRunState> {
  const query = querySchema.safeParse(formData.get("query"));
  const schedule = scheduleSchema.safeParse(formData.get("schedule"));
  if (!query.success) return { error: query.error.issues[0].message };
  if (!schedule.success) return { error: "Pick daily or weekly." };

  const supabase = await createClient();
  const { data: claims } = await supabase.auth.getClaims();
  if (!claims?.claims) redirect("/auth/login");

  const { error } = await supabase
    .from("saved_queries")
    .insert({ query: query.data, schedule: schedule.data });
  if (error) {
    if (error.hint?.startsWith("limit_")) return { error: error.message };
    console.error("saveQuery:", error);
    return { error: "Could not save the schedule. Try again." };
  }
  revalidatePath("/protected");
  return { error: undefined, saved: true };
}

/** Deletes one of the user's saved queries. RLS limits it to their own rows. */
export async function deleteSavedQuery(formData: FormData): Promise<void> {
  const id = z.uuid().safeParse(formData.get("id"));
  if (!id.success) return;
  const supabase = await createClient();
  const { data: claims } = await supabase.auth.getClaims();
  if (!claims?.claims) redirect("/auth/login");
  await supabase.from("saved_queries").delete().eq("id", id.data);
  revalidatePath("/protected");
}
