import Link from "next/link";
import { AuthButton } from "../auth-button";

export const metadata = { title: "Sign In" };

export default async function LoginPage({ searchParams }: PageProps<"/login">) {
  const { error } = await searchParams;
  return (
    <main className="mx-auto flex min-h-dvh max-w-sm flex-col justify-center gap-6 px-6">
      <div>
        <h1 className="text-2xl font-semibold">ChatFlow</h1>
        <p className="mt-1 text-sm text-muted">This is a private app. Only its owner can sign in.</p>
      </div>
      {error && (
        <p role="alert" className="text-sm text-bad">
          You weren’t signed in. Use the owner’s Google account.
        </p>
      )}
      <AuthButton action="signIn" />
      <Link href="/privacy" className="text-sm text-muted underline underline-offset-2">Privacy Policy</Link>
    </main>
  );
}
