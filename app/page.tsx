import Link from "next/link";
import { Suspense } from "react";
import { AuthButton } from "@/components/auth-button";
import { EnvVarWarning } from "@/components/env-var-warning";
import { ThemeSwitcher } from "@/components/theme-switcher";
import { Button } from "@/components/ui/button";
import { hasEnvVars } from "@/lib/utils";

export default function Home() {
  return (
    <main className="min-h-screen flex flex-col items-center">
      <div className="flex-1 w-full flex flex-col gap-20 items-center">
        <nav className="w-full flex justify-center border-b border-b-foreground/10 h-16">
          <div className="w-full max-w-5xl flex justify-between items-center p-3 px-5 text-sm">
            <Link href="/" className="font-semibold">
              leancrawl research
            </Link>
            {!hasEnvVars ? (
              <EnvVarWarning />
            ) : (
              <Suspense>
                <AuthButton />
              </Suspense>
            )}
          </div>
        </nav>

        <section className="flex-1 flex flex-col gap-6 max-w-2xl p-5 text-center items-center">
          <h1 className="text-3xl lg:text-4xl font-bold">Sourced answers from a research agent</h1>
          <p className="text-muted-foreground leading-relaxed">
            Ask a question. An agent searches the web, reads the pages it needs and writes a short
            answer that cites only what it actually read. Runs are queued, capped and tracked, and
            can repeat daily or weekly.
          </p>
          <div className="flex gap-3">
            <Button asChild>
              <Link href="/protected">Start researching</Link>
            </Button>
            <Button asChild variant="outline">
              <a href="https://github.com/M-Wham/leancrawl-research" target="_blank" rel="noreferrer">
                Source on GitHub
              </a>
            </Button>
          </div>
        </section>

        <footer className="w-full flex items-center justify-center border-t mx-auto text-center text-xs gap-8 py-16">
          <p>
            Built with Next.js, Supabase, the Vercel AI SDK and{" "}
            <a href="https://github.com/M-Wham/leancrawl" target="_blank" rel="noreferrer" className="font-bold hover:underline">
              leancrawl
            </a>
          </p>
          <ThemeSwitcher />
        </footer>
      </div>
    </main>
  );
}
