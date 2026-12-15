"use client";

import { useEffect, useRef } from "react";
import { DraftItem, newId } from "@/lib/draft";
import { LIMITS } from "@/lib/validation";

type Props = {
  items: DraftItem[];
  onChange: (items: DraftItem[]) => void;
  errors: Record<string, string>;
  /** Gifts that are always shown and can't be removed. */
  minRows?: number;
};

export default function WishlistEditor({ items, onChange, errors, minRows = 0 }: Props) {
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
    onChange([...items, { id, name: "", url: "", price: "" }]);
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
        {full ? <span className="hint">{LIMITS.wishlistItems} gifts max.</span> : null}
      </div>
    </div>
  );
}
