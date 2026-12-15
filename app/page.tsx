import Link from "next/link";
import Intro from "@/components/Intro";
import { getPublicSettings } from "@/lib/server/store";
import { FIXED_TIME_LABEL, longDateLabel } from "@/lib/days";

export const dynamic = "force-dynamic";

export default async function Home() {
  const s = await getPublicSettings();
  const event = s?.event ?? null;

  return (
    <>
      <Intro />
      <main className="invite">
        <div className="invite-card">
        <img className="logo invite-logo" src="/logo.png" alt="" width={220} height={220} />
        <h1 data-intro-replay="">An Asianhood Christmas 2026</h1>

        {event ? (
        <dl>
          {event.date ? (
            <>
              <dt>Date</dt>
              <dd>{longDateLabel(event.date)}</dd>
            </>
          ) : null}
          {event ? (
            <>
              <dt>Time</dt>
              <dd>{event.time || FIXED_TIME_LABEL.replace(/^a/, "A")}</dd>
            </>
          ) : null}
          {event?.location ? (
            <>
              <dt>Where</dt>
              <dd>{event.location}</dd>
            </>
          ) : null}
        </dl>
        ) : null}

        {event?.instructions ? <p className="instructions">{event.instructions}</p> : null}

        {!s ? (
          <p>The site can&apos;t reach its database right now. Try again later.</p>
        ) : s.registrationOpen ? (
          <Link href="/register" className="btn btn-primary" style={{ minWidth: 180, fontSize: "1.15rem" }}>
            Register
          </Link>
        ) : (
          <p>Registration is closed.</p>
        )}
        </div>

      </main>
    </>
  );
}
