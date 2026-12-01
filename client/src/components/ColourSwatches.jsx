import { hasColours } from "../utils/colours";
import "./ColourSwatches.css";

// "● ● ● 3 colours" on a product card, for products that come in colours.
// Colours without a swatch show as a neutral dot.
export default function ColourSwatches({ product, max = 5 }) {
  if (!hasColours(product)) return null;
  const colours = product.variants;
  const names = colours.map((v) => v.name).join(", ");
  return (
    <span className="colour-swatches" title={names} aria-label={`Comes in ${colours.length} colours: ${names}`}>
      <span className="colour-swatches-dots" aria-hidden="true">
        {colours.slice(0, max).map((v) => (
          <span
            key={v._id}
            className={`colour-swatches-dot ${Number(v.stock) > 0 ? "" : "is-out"}`}
            style={v.swatch ? { background: v.swatch } : undefined}
          />
        ))}
      </span>
      <span className="colour-swatches-label" aria-hidden="true">
        {colours.length} colour{colours.length === 1 ? "" : "s"}
      </span>
    </span>
  );
}
