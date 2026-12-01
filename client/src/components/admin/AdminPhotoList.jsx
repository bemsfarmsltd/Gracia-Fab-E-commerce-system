import { useState } from "react";

// "More photos" in the product form: extra photos for the product page
// gallery, after the main and second photo. Upload several at once, re-order,
// remove. value: [url]; uploadImage(file) → Promise<url>.
const MAX_MORE_PHOTOS = 8; // with the main and second photo, 10 in all

export default function AdminPhotoList({ value, onChange, uploadImage }) {
  const [uploading, setUploading] = useState(0);
  const [error, setError] = useState("");
  const room = MAX_MORE_PHOTOS - value.length;

  const addFiles = async (fileList) => {
    const files = [...(fileList || [])].filter((f) => f.type.startsWith("image/"));
    if (!files.length) return;
    setError("");
    const take = files.slice(0, room);
    if (files.length > room) setError(`Only ${MAX_MORE_PHOTOS} more photos fit: the first ${room} were added.`);
    setUploading(take.length);
    const added = [];
    for (const file of take) {
      try {
        added.push(await uploadImage(file));
      } catch (err) {
        setError(err.message || "Upload failed");
      } finally {
        setUploading((n) => n - 1);
      }
    }
    if (added.length) onChange([...value, ...added]);
  };
  const move = (i, by) => {
    const next = [...value];
    const [url] = next.splice(i, 1);
    next.splice(i + by, 0, url);
    onChange(next);
  };

  return (
    <div className="form-group photo-list" data-testid="more-photos">
      <label>More photos ({value.length} of {MAX_MORE_PHOTOS})</label>
      <p className="photo-list-hint">
        Shown in the product page gallery after the main and second photo: other angles, close-ups, the label.
      </p>
      {error && <div className="admin-error" role="alert">⚠️ {error}</div>}
      {value.length > 0 && (
        <ol className="photo-list-grid">
          {value.map((url, i) => (
            <li key={`${url}-${i}`} className="photo-list-item">
              <img
                src={url}
                alt={`More photo ${i + 1}`}
                onError={(e) => {
                  e.currentTarget.src = "/product-placeholder.svg";
                }}
              />
              <div className="photo-list-actions">
                <button type="button" onClick={() => move(i, -1)} disabled={i === 0} aria-label={`Move photo ${i + 1} earlier`}>←</button>
                <button type="button" onClick={() => move(i, 1)} disabled={i === value.length - 1} aria-label={`Move photo ${i + 1} later`}>→</button>
                <button type="button" className="photo-list-remove" onClick={() => onChange(value.filter((_, j) => j !== i))} aria-label={`Remove photo ${i + 1}`}>✕</button>
              </div>
            </li>
          ))}
        </ol>
      )}
      <label className={`btn-file-upload photo-list-add ${room <= 0 || uploading ? "is-disabled" : ""}`}>
        {uploading ? `Uploading ${uploading}…` : room <= 0 ? "All 8 photos added" : "📁 Add photos"}
        <input
          type="file"
          accept="image/jpeg,image/png,image/webp,image/gif"
          multiple
          disabled={room <= 0 || uploading > 0}
          onChange={(e) => {
            addFiles(e.target.files);
            e.target.value = "";
          }}
          style={{ display: "none" }}
        />
      </label>
    </div>
  );
}
