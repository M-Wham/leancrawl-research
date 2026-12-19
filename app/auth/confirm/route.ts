import { createClient } from "@/lib/supabase/server";
import { safeNextPath } from "@/lib/auth";
import { type EmailOtpType } from "@supabase/supabase-js";
import { redirect } from "next/navigation";
import { type NextRequest } from "next/server";

export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const token_hash = searchParams.get("token_hash");
  const type = searchParams.get("type") as EmailOtpType | null;
  // Same-site paths only: a crafted link must not redirect off the site.
  const next = safeNextPath(searchParams.get("next"), "/");

  if (token_hash && type) {
    const supabase = await createClient();
    const { error } = await supabase.auth.verifyOtp({ type, token_hash });
    if (!error) redirect(next);
    redirect(`/auth/error?error=${encodeURIComponent(error.message)}`);
  }
  redirect(`/auth/error?error=${encodeURIComponent("No token hash or type")}`);
}
