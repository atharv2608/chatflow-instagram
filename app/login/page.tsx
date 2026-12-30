import Link from "next/link";
import { AuthButton } from "../auth-button";
import { Icon, Logo } from "../icons";

export const metadata = { title: "Sign In" };

export default async function LoginPage({ searchParams }: PageProps<"/login">) {
  const { error } = await searchParams;
  return (
    <main className="grid min-h-dvh place-items-center p-6">
      <div className="card w-full max-w-sm space-y-6 p-6 sm:p-8">
        <div>
          <Logo size={36} />
          <h1 className="mt-5 text-xl">Sign in to ChatFlow</h1>
          <p className="mt-1 text-sm text-balance text-muted">This is a private app. Only its owner can sign in.</p>
        </div>
        {error && (
          <p role="alert" className="flex gap-2 rounded-md bg-bad-soft p-3 text-sm">
            <span className="text-bad"><Icon name="warning" /></span>You weren’t signed in. Use the owner’s Google account.
          </p>
        )}
        <AuthButton action="signIn" className="btn btn-primary w-full" />
        <Link href="/privacy" className="block text-sm text-muted underline underline-offset-2">Privacy Policy</Link>
      </div>
    </main>
  );
}
