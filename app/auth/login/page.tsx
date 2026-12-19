import { GitHubLoginButton } from "@/components/github-login-button";
import { LoginForm } from "@/components/login-form";

export default function Page() {
  return (
    <div className="flex min-h-svh w-full items-center justify-center p-6 md:p-10">
      <div className="flex w-full max-w-sm flex-col gap-4">
        <GitHubLoginButton />
        <p className="text-center text-xs text-muted-foreground">or with email</p>
        <LoginForm />
      </div>
    </div>
  );
}
