"use client";

import { useState } from "react";
import type { ParticipantRecord } from "@/lib/server/types";
import { AdminData, api } from "./api";
import WishlistEditor from "@/components/register/WishlistEditor";
import { DraftItem, newId } from "@/lib/draft";
import { FOOD_OPTIONS, LIMITS } from "@/lib/validation";

type Props = { data: AdminData; token: string; reload: () => Promise<void> };

export function flagsFor(p: ParticipantRecord): string[] {
  const f: string[] = [];
  if (p.availability.length === 0) f.push("No days picked");
  if (p.secretSanta && p.wishlist.length < LIMITS.minWishlistItems) f.push(`Fewer than ${LIMITS.minWishlistItems} wishlist items`);
  if (p.secretSanta && !p.hasPortrait) f.push("No drawing");
  return f;
}

export default function ParticipantsTab({ data, token, reload }: Props) {
  const { settings, participants } = data;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<string | null>(null);
  const [portraits, setPortraits] = useState<Record<string, string>>({});

  const santaCount = participants.filter((p) => p.secretSanta).length;

  const toggleRegistration = async () => {
    setBusy(true);
    setError(null);
    try {
      await api(token, "/api/admin/settings", {
        method: "PATCH",
        body: JSON.stringify({ registrationOpen: !settings.registrationOpen }),
      });
      await reload();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const remove = async (id: string) => {
    setBusy(true);
    setError(null);
    try {
      await api(token, `/api/admin/participants/${id}`, { method: "DELETE" });
      setDeleting(null);
      await reload();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const togglePortrait = async (id: string) => {
    if (portraits[id]) {
      setPortraits(({ [id]: _, ...rest }) => rest);
      return;
    }
    try {
      const r = await api<{ url: string }>(token, `/api/admin/participants/${id}/portrait`);
      setPortraits((p) => ({ ...p, [id]: r.url }));
    } catch (e) {
      setError((e as Error).message);
    }
  };

  return (
    <div>
      <div className="status-line spread">
        <span>
          Registration is <strong>{settings.registrationOpen ? "open" : "closed"}</strong>.
        </span>
        <button type="button" className="btn btn-small" onClick={toggleRegistration} disabled={busy}>
          {settings.registrationOpen ? "Close registration" : "Open registration"}
        </button>
      </div>

      <p>
        {participants.length} registered, {santaCount} in the Secret Santa.
        <br />
        <span className="muted small">
          Food:{" "}
          {(Object.keys(FOOD_OPTIONS) as (keyof typeof FOOD_OPTIONS)[])
            .map((k) => `${FOOD_OPTIONS[k]} ${participants.filter((p) => p.foodPreference === k).length}`)
            .join(" · ")}
        </span>
      </p>

      {error ? <div className="error-box">{error}</div> : null}

      {participants.length === 0 ? (
        <p className="muted">Nobody yet.</p>
      ) : (
        <table className="ptable">
          <thead>
            <tr>
              <th>Name</th>
              <th>Secret Santa</th>
              <th>Wishlist</th>
              <th>Schedule / concerns</th>
              <th>Missing</th>
              <th>
                <span className="sr-only">Actions</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {participants.map((p) =>
              editing === p.id ? (
                <tr key={p.id}>
                  <td colSpan={6}>
                    <EditForm
                      p={p}
                      token={token}
                      onDone={async (saved) => {
                        setEditing(null);
                        if (saved) await reload();
                      }}
                    />
                  </td>
                </tr>
              ) : (
                <tr key={p.id}>
                  <td data-label="Name">
                    <strong>{p.name}</strong>
                    <div className="muted small">
                      {new Date(p.createdAt).toLocaleDateString("en-US", { month: "short", day: "numeric" })} ·{" "}
                      {p.availability.length} {p.availability.length === 1 ? "day" : "days"}
                    </div>
                    {portraits[p.id] ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img className="portrait-img" src={portraits[p.id]} alt={`Drawing by ${p.name}`} style={{ marginTop: 8 }} />
                    ) : null}
                  </td>
                  <td data-label="Secret Santa">{p.secretSanta ? "Yes" : "No"}</td>
                  <td data-label="Wishlist">
                    {p.secretSanta ? (
                      <>
                        {p.wishlist.length ? (
                          <ol style={{ margin: 0, paddingLeft: 18 }}>
                            {p.wishlist.map((w, i) => (
                              <li key={i}>
                                {w.url ? (
                                  <a
                                    href={/^https?:\/\//i.test(w.url) ? w.url : undefined}
                                    target="_blank"
                                    rel="noopener noreferrer nofollow"
                                  >
                                    {w.name}
                                  </a>
                                ) : (
                                  w.name
                                )}
                                {w.price !== null ? <span className="muted"> ${w.price.toFixed(2)}</span> : null}
                                {w.photoPath && data.photoUrls?.[w.photoPath] ? (
                                  <a className="wish-photo-link" href={data.photoUrls[w.photoPath]} target="_blank" rel="noopener noreferrer">
                                    {/* eslint-disable-next-line @next/next/no-img-element */}
                                    <img src={data.photoUrls[w.photoPath]} alt={`Photo of ${w.name}`} />
                                  </a>
                                ) : null}
                              </li>
                            ))}
                          </ol>
                        ) : (
                          <span className="muted">Empty</span>
                        )}
                      </>
                    ) : (
                      <span className="muted">n/a</span>
                    )}
                  </td>
                  <td data-label="Schedule / concerns" style={{ whiteSpace: "pre-wrap" }}>
                    {p.favoriteFood ? (
                      <div>
                        <strong>Favorite food:</strong> {p.favoriteFood}
                      </div>
                    ) : null}
                    {p.foodPreference ? (
                      <div>
                        <strong>Food:</strong> {FOOD_OPTIONS[p.foodPreference]}
                      </div>
                    ) : null}
                    {p.availabilityNote ? (
                      <div>
                        <strong>Schedule:</strong> {p.availabilityNote}
                      </div>
                    ) : null}
                    {p.notes ? (
                      <div>
                        <strong>Concerns:</strong> {p.notes}
                      </div>
                    ) : null}
                    {!p.favoriteFood && !p.foodPreference && !p.availabilityNote && !p.notes ? <span className="muted">None</span> : null}
                  </td>
                  <td data-label="Missing">
                    {flagsFor(p).map((f) => (
                      <span key={f} className="flag">
                        {f}
                      </span>
                    ))}
                    {flagsFor(p).length === 0 ? <span className="muted">Nothing</span> : null}
                  </td>
                  <td>
                    {deleting === p.id ? (
                      <div className="confirm-inline" style={{ flexDirection: "column", alignItems: "flex-start" }}>
                        <span>Delete {p.name}? This can&apos;t be undone.</span>
                        <div className="row">
                          <button type="button" className="btn btn-small btn-danger" disabled={busy} onClick={() => remove(p.id)}>
                            Delete
                          </button>
                          <button type="button" className="btn btn-small" onClick={() => setDeleting(null)}>
                            Cancel
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="row" style={{ gap: 4 }}>
                        <button type="button" className="btn btn-small" onClick={() => setEditing(p.id)}>
                          Edit
                        </button>
                        {p.hasPortrait ? (
                          <button type="button" className="btn btn-small" onClick={() => togglePortrait(p.id)}>
                            {portraits[p.id] ? "Hide drawing" : "Show drawing"}
                          </button>
                        ) : null}
                        <button type="button" className="btn btn-small btn-danger" onClick={() => setDeleting(p.id)}>
                          Delete
                        </button>
                      </div>
                    )}
                  </td>
                </tr>
              ),
            )}
          </tbody>
        </table>
      )}
    </div>
  );
}

function EditForm({ p, token, onDone }: { p: ParticipantRecord; token: string; onDone: (saved: boolean) => void }) {
  const [name, setName] = useState(p.name);
  const [secretSanta, setSecretSanta] = useState(p.secretSanta);
  const [items, setItems] = useState<DraftItem[]>(
    p.wishlist.map((w) => ({
      id: newId(),
      name: w.name,
      url: w.url ?? "",
      price: w.price === null ? "" : String(w.price),
      photoPath: w.photoPath ?? null,
    })),
  );
  const [availabilityNote, setAvailabilityNote] = useState(p.availabilityNote ?? "");
  const [notes, setNotes] = useState(p.notes ?? "");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api(token, `/api/admin/participants/${p.id}`, {
        method: "PATCH",
        body: JSON.stringify({
          name,
          secretSanta,
          wishlist: items
            .filter((w) => w.name.trim() || w.url.trim() || w.price.trim())
            .map((w) => ({ name: w.name, url: w.url.trim() || null, price: w.price.trim() || null, photoPath: w.photoPath ?? null })),
          availabilityNote,
          notes,
        }),
      });
      onDone(true);
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  };

  return (
    <form onSubmit={save} style={{ padding: "8px 0" }}>
      <h3>Edit {p.name}</h3>
      <div className="form-grid">
        <div className="field">
          <label htmlFor={`e-name-${p.id}`}>Name</label>
          <input id={`e-name-${p.id}`} className="input" maxLength={LIMITS.name} value={name} onChange={(e) => setName(e.target.value)} />
        </div>
        <div className="field">
          <span style={{ display: "block", fontWeight: 700, marginBottom: 6 }}>Secret Santa</span>
          <label className="checkbox">
            <input type="checkbox" checked={secretSanta} onChange={(e) => setSecretSanta(e.target.checked)} /> In the Secret Santa
          </label>
        </div>
      </div>
      <div className="field">
        <span style={{ display: "block", fontWeight: 700, marginBottom: 6 }}>Wishlist</span>
        <WishlistEditor items={items} onChange={setItems} errors={{}} />
      </div>
      <div className="form-grid">
        <div className="field">
          <label htmlFor={`e-avnote-${p.id}`}>Schedule notes</label>
          <textarea id={`e-avnote-${p.id}`} className="textarea" maxLength={LIMITS.availabilityNote} value={availabilityNote} onChange={(e) => setAvailabilityNote(e.target.value)} />
        </div>
        <div className="field">
          <label htmlFor={`e-notes-${p.id}`}>Concerns</label>
          <textarea id={`e-notes-${p.id}`} className="textarea" maxLength={LIMITS.notes} value={notes} onChange={(e) => setNotes(e.target.value)} />
        </div>
      </div>
      {error ? <div className="error-box">{error}</div> : null}
      <div className="row">
        <button type="submit" className="btn btn-go btn-small" disabled={busy}>
          {busy ? "Saving…" : "Save"}
        </button>
        <button type="button" className="btn btn-small" onClick={() => onDone(false)}>
          Cancel
        </button>
      </div>
    </form>
  );
}
