/** Shared empty/error state panels for the RBAC-aware pages. */

export function NotConfigured() {
  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center gap-3 px-6 text-center">
      <h1 className="text-xl font-bold">Not configured</h1>
      <p className="text-sm text-zinc-500">
        Supabase is not configured. Set the Supabase env vars to enable authentication.
      </p>
    </main>
  );
}

export function Denied({ message }: { message?: string }) {
  return (
    <div className="rounded-lg border border-amber-300 bg-amber-50 p-6 text-sm text-amber-800 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
      {message ?? 'You do not have permission to view this resource.'}
    </div>
  );
}

export function LoadError({ error }: { error?: string }) {
  return <p className="text-sm text-red-600">Could not load data: {error ?? 'unknown error'}</p>;
}
