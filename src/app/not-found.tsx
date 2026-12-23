import type { Metadata } from "next";
import Link from "next/link";
import { CATEGORIES } from "@/lib/categories";
import { SITE_NAME } from "@/lib/site";

export const metadata: Metadata = {
  title: "Page not found",
  robots: { index: false, follow: true },
};

export default function NotFound() {
  return (
    <main className="mx-auto max-w-3xl px-4 py-16 sm:px-6">
      <p className="text-sm font-semibold uppercase tracking-wide text-text-secondary">404</p>
      <h1 className="mt-2 text-3xl font-extrabold text-text-primary">We could not find that page</h1>
      <p className="mt-4 text-text-secondary leading-relaxed">
        The link may be old, or the address may have a typo. Every tool on {SITE_NAME} is free and
        needs no account, so try one of these instead.
      </p>

      <p className="mt-6">
        <Link href="/" className="text-primary-600 underline">
          Go to the home page
        </Link>
      </p>

      <h2 className="mt-10 text-lg font-bold text-text-primary">Browse by category</h2>
      <ul className="mt-4 grid gap-3 sm:grid-cols-2">
        {CATEGORIES.map((category) => (
          <li key={category.key}>
            <Link
              href={`/${category.key}`}
              className="block rounded-lg border border-border-default p-4 hover:border-primary-600"
            >
              <span className="font-semibold text-text-primary">{category.title}</span>
              <span className="mt-1 block text-sm text-text-secondary">{category.description}</span>
            </Link>
          </li>
        ))}
      </ul>
    </main>
  );
}
