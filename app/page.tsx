import { requireOwner } from "@/lib/server";
import { AuthButton } from "./auth-button";

export default async function HomePage() {
  const { user } = await requireOwner();
  return (
    <main className="mx-auto max-w-3xl px-6 py-12">
      <h1 className="text-2xl font-semibold">ChatFlow</h1>
      <p className="mt-1 mb-6 text-sm text-neutral-600 dark:text-neutral-400">Signed in as {user.email}</p>
      <AuthButton action="signOut" />
    </main>
  );
}
