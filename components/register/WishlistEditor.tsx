"use client";

import { useEffect, useRef, useState } from "react";
import { DraftItem, newId, PHOTO_BUDGET, photoTotal } from "@/lib/draft";
import { shrinkPhoto } from "@/lib/photo";
import { LIMITS } from "@/lib/validation";

type Props = {
  items: DraftItem[];
  onChange: (items: DraftItem[]) => void;
  errors: Record<string, string>;
  /** Gifts that are always shown and can't be removed. */
  minRows?: number;
  /** Offer an optional photo per gift (registration form). */
  photos?: boolean;
};

export default function WishlistEditor({ items, onChange, errors, minRows = 0, photos = false }: Props) {
  const [photoBusy, setPhotoBusy] = useState<string | null>(null);
  const [photoErr, setPhotoErr] = useState<Record<string, string>>({});
  const itemsRef = useRef(items);
  itemsRef.current = items;

  const pickPhoto = async (id: string, file: File | undefined) => {
    if (!file) return;
    setPhotoBusy(id);
    setPhotoErr((e) => ({ ...e, [id]: "" }));
    try {
      const photo = await shrinkPhoto(file);
      const others = photoTotal(itemsRef.current.filter((it) => it.id !== id));
      if (others + photo.length > PHOTO_BUDGET) {
        throw new Error("That's the max for photos. Remove a photo from another gift to add this one.");
      }
      // use the latest list: the user may have typed while the photo was processing
      onChange(itemsRef.current.map((it) => (it.id === id ? { ...it, photo } : it)));
    } catch (e) {
      setPhotoErr((er) => ({ ...er, [id]: (e as Error).message }));
    } finally {
      setPhotoBusy(null);
    }
  };
  const update = (id: string, patch: Partial<DraftItem>) =>
    onChange(items.map((it) => (it.id === id ? { ...it, ...patch } : it)));

  const focusId = useRef<string | null>(null);
  useEffect(() => {
    // focus the new gift's name field once it has rendered
    if (focusId.current && items.some((i) => i.id === focusId.current)) {
      document.getElementById(`wish-name-${focusId.current}`)?.focus();
      focusId.current = null;
    }
  }, [items]);

  const full = items.length >= LIMITS.wishlistItems;
  const add = () => {
    if (full) return;
    const id = newId();
    focusId.current = id;
    onChange([...items, { id, name: "", url: "", price: "", photo: "" }]);
  };

  return (
    <div className="wish">
      {items.length === 0 ? <p className="muted">No gifts yet.</p> : null}
      {items.map((it, i) => {
        const n = i + 1;
        const err = errors[it.id];
        return (
          <fieldset key={it.id} className="gift" aria-describedby={err ? `wish-err-${it.id}` : undefined}>
            <legend>
              Gift {n}
              {i < minRows ? (
                <>
                  <span className="req" aria-hidden="true">
                    {" "}*
                  </span>
                  <span className="sr-only"> (required)</span>
                </>
              ) : null}
            </legend>
            {i >= minRows ? (
              <button
                type="button"
                className="btn-link small gift-remove"
                onClick={() => onChange(items.filter((x) => x.id !== it.id))}
              >
                Remove<span className="sr-only"> gift {n}</span>
              </button>
            ) : null}

            <div className="gift-field">
              <label htmlFor={`wish-name-${it.id}`}>Item name</label>
              <input
                id={`wish-name-${it.id}`}
                className="input"
                maxLength={LIMITS.itemName}
                value={it.name}
                aria-invalid={err && !it.name.trim() ? true : undefined}
                onChange={(e) => update(it.id, { name: e.target.value })}
              />
            </div>

            <div className="gift-extra">
              <div className="gift-field">
                <label htmlFor={`wish-url-${it.id}`}>
                  Product link <span className="optional">(optional)</span>
                </label>
                <input
                  id={`wish-url-${it.id}`}
                  className="input"
                  type="text"
                  inputMode="url"
                  autoCapitalize="off"
                  autoCorrect="off"
                  spellCheck={false}
                  enterKeyHint="next"
                  placeholder="https://"
                  maxLength={LIMITS.itemUrl}
                  value={it.url}
                  onChange={(e) => update(it.id, { url: e.target.value })}
                />
              </div>
              <div className="gift-field">
                <label htmlFor={`wish-price-${it.id}`}>
                  Price <span className="optional">(optional)</span>
                </label>
                <div className="money">
                  <span aria-hidden="true">$</span>
                  <input
                    id={`wish-price-${it.id}`}
                    className="input"
                    inputMode="decimal"
                    maxLength={9}
                    value={it.price}
                    onChange={(e) => update(it.id, { price: e.target.value })}
                  />
                </div>
              </div>
            </div>

            {photos ? (
              <div className="gift-photo">
                <span className="gift-photo-label">
                  Photo <span className="optional">(optional)</span>
                </span>
                <div className="gift-photo-row">
                  {it.photo ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img className="gift-thumb" src={it.photo} alt={`Photo for gift ${n}`} />
                  ) : null}
                  <label className="btn btn-small photo-pick">
                    {photoBusy === it.id ? "Loading…" : it.photo ? "Change photo" : "+ Add photo"}
                    <input
                      type="file"
                      accept="image/*"
                      className="sr-only"
                      disabled={photoBusy !== null}
                      onChange={(e) => {
                        void pickPhoto(it.id, e.target.files?.[0]);
                        e.target.value = ""; // allow picking the same file again
                      }}
                    />
                  </label>
                  {it.photo ? (
                    <button type="button" className="btn-link small" onClick={() => update(it.id, { photo: "" })}>
                      Remove photo
                    </button>
                  ) : null}
                </div>
                {photoErr[it.id] ? <p className="field-error">{photoErr[it.id]}</p> : null}
              </div>
            ) : null}

            {err ? (
              <p className="field-error" id={`wish-err-${it.id}`}>
                {err}
              </p>
            ) : null}
          </fieldset>
        );
      })}

      <div className="wish-add">
        <button type="button" className="btn btn-small" onClick={add} disabled={full}>
          + Add another item
        </button>
        {full ? <span className="hint">That&apos;s {LIMITS.wishlistItems} gifts. Santa has limits.</span> : null}
      </div>
    </div>
  );
}
