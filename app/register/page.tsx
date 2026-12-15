import Link from "next/link";
import RegisterForm from "@/components/register/RegisterForm";
import { getPublicSettings } from "@/lib/server/store";

export const dynamic = "force-dynamic";

export const metadata = { title: "Register · Friendsmas 2026" };

export default async function RegisterPage() {
  const s = await getPublicSettings();
  return (
    <main className="page">
      <div className="topbar">
        <Link href="/" className="home">
          Friendsmas 2026
        </Link>
      </div>
      {!s ? (
        <p>The site can&apos;t reach its database right now. Try again later.</p>
      ) : !s.registrationOpen ? (
        <>
          <h1>Register</h1>
          <p>Registration is closed.</p>
        </>
      ) : (
        <RegisterForm />
      )}
    </main>
  );
}
