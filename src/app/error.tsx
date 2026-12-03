"use client";

import { SITE } from "@/lib/site";

// Shown when a page fails (for example the booking system is briefly unreachable).
export default function ErrorPage({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <div className="mx-auto max-w-xl px-4 pt-40 text-center">
      <h1 className="font-display text-5xl">Something went wrong.</h1>
      <p className="mt-4 text-basalt-soft">
        We couldn&apos;t load this page just now. Try again, or call or text us at{" "}
        <a className="underline" href={`tel:${SITE.phone.e164}`}>
          {SITE.phone.display}
        </a>{" "}
        and we&apos;ll help you book.
      </p>
      <button
        type="button"
        onClick={reset}
        className="mt-8 inline-block rounded-full bg-river px-6 py-3 font-medium text-on-dark hover:bg-river-2"
      >
        Try again
      </button>
    </div>
  );
}
