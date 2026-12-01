import { useState } from "react";
import { blankColour } from "../../utils/colourForm";

// The colours a product comes in (a wig in Black, Brown, Blonde…), edited in
// the product form. Each colour has a name, an optional swatch, photo and
// price. Stock isn't set here: each colour is counted in Inventory or a stock
// take, like any product. See server/services/variants.js.
//
// value: [{ _id?, name, swatch, image, price, stock?, sku? }]
// uploadImage(file) → Promise<url>

export default function AdminColourEditor({ value, onChange, uploadImage, basePrice, formatPrice }) {
  const [uploadingKey, setUploadingKey] = useState(null);
  const [error, setError] = useState("");
  const naira = (n) => (formatPrice ? formatPrice(n) : `₦${Number(n || 0).toLocaleString()}`);

  const update = (key, patch) => onChange(value.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  const move = (i, by) => {
    const next = [...value];
    const [row] = next.splice(i, 1);
    next.splice(i + by, 0, row);
    onChange(next);
  };
  const remove = (row) => {
    if (row._id && Number(row.stock) > 0) {
      const ok = window.confirm(
        `Remove "${row.name}"? Its ${row.stock} in stock will be written off as a correction when you save.`,
      );
      if (!ok) return;
    }
    onChange(value.filter((r) => r.key !== row.key));
  };
  const upload = async (row, file) => {
    if (!file) return;
    if (!file.type.startsWith("image/")) return setError("Please choose an image file (JPG, PNG, WebP…)");
    setError("");
    setUploadingKey(row.key);
    try {
      const url = await uploadImage(file);
      update(row.key, { image: url });
    } catch (err) {
      setError(err.message || "Upload failed");
    } finally {
      setUploadingKey(null);
    }
  };

  return (
    <fieldset className="colour-editor" data-testid="colour-editor">
      <legend>Colours</legend>
      <p className="colour-editor-hint">
        One product in several colours (a wig in Black, Brown and Blonde): customers choose the colour on the
        product page. Leave a colour's photo or price empty to use the product's. Count each colour's stock in
        Inventory.
      </p>
      {error && <div className="admin-error" role="alert">⚠️ {error}</div>}

      {value.length > 0 && (
        <ol className="colour-editor-list">
          {value.map((row, i) => (
            <li key={row.key} className="colour-editor-row">
              <div className="colour-editor-thumb">
                <img
                  src={row.image || "/product-placeholder.svg"}
                  alt=""
                  onError={(e) => {
                    e.currentTarget.src = "/product-placeholder.svg";
                  }}
                />
              </div>

              <div className="colour-editor-fields">
                <div className="colour-editor-line">
                  <label className="colour-editor-swatch" title="Swatch colour">
                    <span className="sr-only">Swatch for colour {i + 1}</span>
                    <input
                      type="color"
                      value={row.swatch || "#cccccc"}
                      onChange={(e) => update(row.key, { swatch: e.target.value })}
                    />
                  </label>
                  <input
                    type="text"
                    className="colour-editor-name"
                    aria-label={`Colour ${i + 1} name`}
                    placeholder="e.g. Honey Blonde"
                    maxLength={40}
                    value={row.name}
                    onChange={(e) => update(row.key, { name: e.target.value })}
                  />
                  <input
                    type="number"
                    className="colour-editor-price"
                    aria-label={`Price for colour ${i + 1}`}
                    min="0"
                    step="100"
                    placeholder={basePrice ? `${naira(basePrice)}` : "Same price"}
                    value={row.price}
                    onChange={(e) => update(row.key, { price: e.target.value })}
                  />
                </div>
                <div className="colour-editor-line">
                  <input
                    type="text"
                    className="colour-editor-image"
                    aria-label={`Photo for colour ${i + 1}`}
                    placeholder="Photo URL, or upload (optional)"
                    value={row.image}
                    onChange={(e) => update(row.key, { image: e.target.value })}
                  />
                  <label className="btn-file-upload">
                    {uploadingKey === row.key ? "Uploading…" : "📁 Photo"}
                    <input
                      type="file"
                      accept="image/jpeg,image/png,image/webp,image/gif"
                      disabled={uploadingKey === row.key}
                      onChange={(e) => upload(row, e.target.files?.[0])}
                      style={{ display: "none" }}
                    />
                  </label>
                </div>
                {row._id && (
                  <span className="colour-editor-meta">
                    {row.sku ? `Code ${row.sku} · ` : ""}
                    {Number(row.stock) || 0} in stock
                  </span>
                )}
              </div>

              <div className="colour-editor-actions">
                <button type="button" onClick={() => move(i, -1)} disabled={i === 0} aria-label={`Move ${row.name || `colour ${i + 1}`} up`}>
                  ↑
                </button>
                <button
                  type="button"
                  onClick={() => move(i, 1)}
                  disabled={i === value.length - 1}
                  aria-label={`Move ${row.name || `colour ${i + 1}`} down`}
                >
                  ↓
                </button>
                <button type="button" className="colour-editor-remove" onClick={() => remove(row)} aria-label={`Remove ${row.name || `colour ${i + 1}`}`}>
                  ✕
                </button>
              </div>
            </li>
          ))}
        </ol>
      )}

      <button
        type="button"
        className="colour-editor-add"
        onClick={() => onChange([...value, blankColour()])}
        disabled={value.length >= 30}
      >
        + Add a colour
      </button>
    </fieldset>
  );
}
