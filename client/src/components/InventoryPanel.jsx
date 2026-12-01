import { useState, useEffect, useMemo, useCallback } from "react";
import API_URL from "../config";
import { buildInventoryCsv, readInventoryCsv, stockRows, stockUpdate } from "../utils/inventoryCsv";
import { LOW_STOCK } from "../utils/stock";
import "./InventoryPanel.css";

const FILTERS = [
  { id: "all", label: "All" },
  { id: "low", label: "Low stock" },
  { id: "out", label: "Out of stock" },
  { id: "in", label: "In stock" },
];

// Low stock: some left, but LOW_STOCK or fewer.
const isLow = (p) => p.stock > 0 && p.stock <= LOW_STOCK;
const matchesFilter = (p, filter) =>
  filter === "out" ? !(p.stock > 0)
    : filter === "in" ? p.stock > 0
      : filter === "low" ? isLow(p)
        : true;

function authHeaders(extra = {}) {
  return {
    Authorization: `Bearer ${localStorage.getItem("token")}`,
    ...extra,
  };
}

// Admin dashboard → Inventory tab. Two ways to enter stock counts:
//  - edit counts inline and save the changed rows in one go
//  - download the sheet, fill it in elsewhere, upload it back
// Both go through PUT /api/admin/products/stock.
// onShowHistory(product): opens that product's stock history (Stock History screen).
function InventoryPanel({ onShowHistory }) {
  const [products, setProducts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [edits, setEdits] = useState({}); // row id (product, or product:colour) -> string as typed
  const [filter, setFilter] = useState("all");
  const [query, setQuery] = useState("");
  const [saving, setSaving] = useState(false);
  const [upload, setUpload] = useState(null); // parsed CSV awaiting confirmation

  // `loading` starts true and only matters for the first load; refreshes after
  // a save keep the table on screen.
  const loadProducts = useCallback(async () => {
    try {
      const res = await fetch(`${API_URL}/api/admin/products`, {
        headers: authHeaders(),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || "Couldn't load products");
      setProducts(data);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    // Fetch-orchestration effect: loadProducts only sets state after its
    // request resolves; the rule can't see past the async call boundary.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    loadProducts();
  }, [loadProducts]);

  // One row per product, or per colour for products in colours.
  const rows = useMemo(() => stockRows(products), [products]);
  const outOfStockCount = rows.filter((p) => !(p.stock > 0)).length;
  const lowStock = rows.filter(isLow).sort((a, b) => a.stock - b.stock || a.name.localeCompare(b.name));

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return rows
      .filter((p) => matchesFilter(p, filter))
      .filter(
        (p) =>
          !q ||
          p.name.toLowerCase().includes(q) ||
          (p.brand || "").toLowerCase().includes(q),
      )
      .sort((a, b) =>
        filter === "low" ? a.stock - b.stock || a.name.localeCompare(b.name) : a.product.name.localeCompare(b.product.name), // colours stay in the order the owner set
      );
  }, [rows, filter, query]);

  // Rows whose typed value is a valid whole number different from the saved one.
  const pending = Object.entries(edits)
    .filter(([id, value]) => {
      const row = rows.find((p) => p._id === id);
      return row && /^\d+$/.test(value) && Number(value) !== row.stock;
    })
    .map(([id, value]) => stockUpdate(rows.find((p) => p._id === id), Number(value)));
  const invalidEdits = Object.values(edits).filter(
    (v) => v !== "" && !/^\d+$/.test(v),
  ).length;

  const saveUpdates = async (updates) => {
    setSaving(true);
    setError("");
    setNotice("");
    try {
      const res = await fetch(`${API_URL}/api/admin/products/stock`, {
        method: "PUT",
        headers: authHeaders({ "Content-Type": "application/json" }),
        body: JSON.stringify({ updates }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || "Couldn't save stock");
      setNotice(
        `Saved ${data.updated} stock count${data.updated === 1 ? "" : "s"}.` +
          (data.notFound?.length
            ? ` ${data.notFound.length} row(s) no longer match a product and were skipped.`
            : ""),
      );
      setEdits({});
      setUpload(null);
      await loadProducts();
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  const handleDownload = () => {
    const blob = new Blob([buildInventoryCsv(products)], {
      type: "text/csv;charset=utf-8",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `gracia-fab-stock-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleUpload = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = ""; // allow re-selecting the same file
    if (!file) return;
    setError("");
    setNotice("");
    const result = readInventoryCsv(await file.text(), products);
    if (result.error) {
      setError(result.error);
      return;
    }
    setUpload({ ...result, fileName: file.name });
  };

  if (loading && products.length === 0) {
    return <p className="admin-loading">Loading inventory...</p>;
  }

  return (
    <div className="admin-content inventory">
      <div className="inventory-intro">
        <div>
          <h2>Inventory</h2>
          <p>
            {products.length} products
            {rows.length !== products.length && ` (${rows.length} rows, counting each colour)`} ·{" "}
            <strong>{outOfStockCount} out of stock</strong>
            {lowStock.length > 0 && (
              <>
                {" "}· <strong>{lowStock.length} running low</strong>
              </>
            )}
            . Products with no
            count are out of stock and can't be bought until one is entered.
          </p>
        </div>
        <div className="inventory-sheet-actions">
          <button
            type="button"
            className="btn-admin-cancel"
            onClick={handleDownload}
            disabled={products.length === 0}
          >
            ⬇ Download stock sheet
          </button>
          <label className="btn-admin-cancel inventory-upload">
            ⬆ Upload filled sheet
            <input type="file" accept=".csv,text/csv" onChange={handleUpload} />
          </label>
        </div>
      </div>

      {lowStock.length > 0 && filter !== "low" && (
        <div className="inventory-low-alert" role="status">
          <p>
            <strong>
              ⚠️ {lowStock.length} product{lowStock.length === 1 ? " is" : "s are"} running low
            </strong>{" "}
            ({LOW_STOCK} or fewer left):{" "}
            {lowStock.slice(0, 5).map((p) => `${p.name} (${p.stock})`).join(", ")}
            {lowStock.length > 5 && `, and ${lowStock.length - 5} more`}.
          </p>
          <button type="button" className="btn-admin-cancel" onClick={() => setFilter("low")}>
            Show low stock
          </button>
        </div>
      )}

      {error && <div className="admin-error">⚠️ {error}</div>}
      {notice && <div className="admin-success">✅ {notice}</div>}

      {upload && (
        <div className="inventory-upload-preview" role="region" aria-label="Sheet upload preview">
          <p>
            <strong>{upload.fileName}</strong>: {upload.updates.length} stock
            change{upload.updates.length === 1 ? "" : "s"}
            {upload.unchanged > 0 && `, ${upload.unchanged} unchanged`}
            {upload.skipped.length > 0 && `, ${upload.skipped.length} skipped`}.
            Blank stock cells are left as they are.
          </p>
          {upload.skipped.length > 0 && (
            <ul>
              {upload.skipped.slice(0, 10).map((s) => (
                <li key={s.line}>
                  Row {s.line}: {s.reason}
                </li>
              ))}
              {upload.skipped.length > 10 && (
                <li>…and {upload.skipped.length - 10} more</li>
              )}
            </ul>
          )}
          <div className="admin-form-actions">
            <button
              type="button"
              className="btn-admin-save"
              disabled={saving || upload.updates.length === 0}
              onClick={() => saveUpdates(upload.updates)}
            >
              {saving ? "Saving..." : `Apply ${upload.updates.length} change${upload.updates.length === 1 ? "" : "s"}`}
            </button>
            <button
              type="button"
              className="btn-admin-cancel"
              onClick={() => setUpload(null)}
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      <div className="inventory-toolbar">
        <div className="inventory-filters" role="group" aria-label="Filter by stock">
          {FILTERS.map((f) => (
            <button
              key={f.id}
              type="button"
              className={`inventory-filter ${filter === f.id ? "active" : ""}`}
              aria-pressed={filter === f.id}
              onClick={() => setFilter(f.id)}
            >
              {f.label}
            </button>
          ))}
        </div>
        <input
          type="search"
          className="inventory-search"
          placeholder="Search products"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          aria-label="Search products"
        />
        <button
          type="button"
          className="btn-admin-save"
          disabled={saving || pending.length === 0 || invalidEdits > 0}
          onClick={() => saveUpdates(pending)}
        >
          {saving
            ? "Saving..."
            : pending.length === 0
              ? "No changes"
              : `Save ${pending.length} change${pending.length === 1 ? "" : "s"}`}
        </button>
      </div>
      {invalidEdits > 0 && (
        <p className="inventory-hint">Stock must be a whole number (0 or more).</p>
      )}

      <table className="admin-table inventory-table">
        <thead>
          <tr>
            <th>Product</th>
            <th>Category</th>
            <th>Stock</th>
            <th>Status</th>
          </tr>
        </thead>
        <tbody>
          {visible.map((product) => {
            const value = edits[product._id] ?? String(product.stock ?? 0);
            const dirty =
              edits[product._id] !== undefined &&
              edits[product._id] !== String(product.stock ?? 0);
            const invalid = value !== "" && !/^\d+$/.test(value);
            return (
              <tr key={product._id} className={dirty ? "is-dirty" : ""}>
                <td className="product-name-cell">
                  <p>{product.colour ? product.product.name : product.name}</p>
                  {product.colour && <span className="inventory-colour">Colour: {product.colour}</span>}
                  {product.brand && <span>{product.brand}</span>}
                  {onShowHistory && (
                    <button type="button" className="inventory-history-link" onClick={() => onShowHistory(product.product)} aria-label={`Stock history of ${product.name}`}>
                      History
                    </button>
                  )}
                </td>
                <td>
                  <span className="category-pill">{product.category}</span>
                </td>
                <td>
                  <input
                    type="number"
                    min="0"
                    step="1"
                    inputMode="numeric"
                    className={`inventory-stock-input ${invalid ? "invalid" : ""}`}
                    value={value}
                    aria-label={`Stock for ${product.name}`}
                    onChange={(e) =>
                      setEdits((prev) => ({
                        ...prev,
                        [product._id]: e.target.value,
                      }))
                    }
                  />
                </td>
                <td>
                  {isLow(product) ? (
                    <span className="inventory-status low">Low · {product.stock} left</span>
                  ) : product.stock > 0 ? (
                    <span className="inventory-status in">In stock</span>
                  ) : (
                    <span className="inventory-status out">Out of stock</span>
                  )}
                </td>
              </tr>
            );
          })}
          {visible.length === 0 && (
            <tr>
              <td colSpan={4} className="inventory-empty">
                No products match.
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}

export default InventoryPanel;
