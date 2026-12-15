import Link from "next/link";

export default function NotFound() {
  return (
    <main className="page">
      <h1>Not here</h1>
      <p>
        <Link href="/">Back to the invitation</Link>
      </p>
    </main>
  );
}
