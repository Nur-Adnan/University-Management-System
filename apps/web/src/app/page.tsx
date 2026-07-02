'use client';

import { useRouter } from 'next/navigation';
import { Button } from '@heroui/react';
import { env } from '@/lib/env';

export default function Home() {
  const router = useRouter();
  return (
    <main className="mx-auto flex min-h-screen max-w-3xl flex-col items-center justify-center gap-6 px-6 text-center">
      <span className="rounded-full border border-zinc-300 px-3 py-1 text-sm text-zinc-500 dark:border-zinc-700 dark:text-zinc-400">
        Phase 0 · Walking skeleton
      </span>
      <h1 className="text-4xl font-bold tracking-tight sm:text-5xl">
        University Management System
      </h1>
      <p className="max-w-xl text-zinc-500 dark:text-zinc-400">
        Modular-monolith platform — Next.js + HeroUI on the web, NestJS + MongoDB on the API.
        Identity &amp; RBAC, the SIS spine, and registration come next.
      </p>
      <div className="flex flex-wrap items-center justify-center gap-3">
        <Button variant="primary" size="lg" onPress={() => router.push('/login')}>
          Sign in
        </Button>
        <Button variant="outline" size="lg" onPress={() => router.push('/dashboard')}>
          Dashboard
        </Button>
      </div>
      <p className="text-xs text-zinc-400">API: {env.NEXT_PUBLIC_API_URL}</p>
    </main>
  );
}
