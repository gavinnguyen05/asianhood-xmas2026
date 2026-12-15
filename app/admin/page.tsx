import Link from "next/link";
import AdminApp from "@/components/admin/AdminApp";
import { isMockBackend } from "@/lib/server/env";

export const dynamic = "force-dynamic";
export const metadata = { title: "Organizer · Friendsmas 2026" };

export default function AdminPage() {
  return (
    <main className="page-wide">
      <div className="topbar">
        <Link href="/" className="home">
          Friendsmas 2026
        </Link>
      </div>
      <AdminApp mock={isMockBackend()} />
    </main>
  );
}
