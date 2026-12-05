import Link from "next/link";

export default function NotFound() {
  return (
    <main id="main" className="mx-auto flex max-w-lg flex-col gap-4 p-6">
      <h1 className="text-title font-bold">Page not found</h1>
      <p>This address does not exist in jalanTerus.</p>
      <Link href="/" className="inline-flex min-h-12 items-center font-semibold text-primary underline">Go home</Link>
    </main>
  );
}
