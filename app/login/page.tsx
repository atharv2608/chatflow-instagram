import { AuthButton } from "../auth-button";

export default async function LoginPage({ searchParams }: PageProps<"/login">) {
  const { error } = await searchParams;
  return (
    <main className="mx-auto flex min-h-dvh max-w-sm flex-col justify-center gap-6 px-6">
      <div>
        <h1 className="text-2xl font-semibold">ChatFlow</h1>
        <p className="mt-1 text-sm text-neutral-600 dark:text-neutral-400">This is a private app. Only its owner can sign in.</p>
      </div>
      {error && (
        <p role="alert" className="text-sm text-red-700 dark:text-red-400">
          You weren&apos;t signed in. Use the owner&apos;s Google account.
        </p>
      )}
      <AuthButton action="signIn" />
    </main>
  );
}
