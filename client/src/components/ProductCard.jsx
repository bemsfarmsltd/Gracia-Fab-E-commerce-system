import { Link } from "react-router-dom";
import { useCart } from "../hooks/useCart";
import WishlistButton from "./WishlistButton";
import "./ProductCard.css";
import { useToast } from "../hooks/useToast";
import { isOutOfStock } from "../utils/stock";
import { useChooseColour } from "../hooks/useChooseColour";
import ColourSwatches from "./ColourSwatches";
import { cardPrice } from "../utils/colours";

function ProductCard({ product }) {
  const { addToCart } = useCart();
  const { addToast } = useToast();
  const chooseColour = useChooseColour();

  const formatPrice = (price) =>
    new Intl.NumberFormat("en-NG", {
      style: "currency",
      currency: "NGN",
      minimumFractionDigits: 0,
    }).format(price);

  const outOfStock = isOutOfStock(product);

  return (
    <div className="product-card">
      <Link to={`/products/${product._id}`}>
        <div className="product-image-wrapper">
          <img
            src={product?.image}
            alt={product.name}
            className="product-image"
            onError={(e) => {
              e.target.onerror = null; // prevent infinite loop
              e.target.src = "/product-placeholder.svg";
            }}
          />
          {outOfStock ? (
            <span className="product-badge product-badge-out">
              Out of Stock
            </span>
          ) : (
            product.isFeatured && <span className="product-badge">New</span>
          )}
          <div className="product-wishlist-btn">
            <WishlistButton productId={product._id} />
          </div>
        </div>
      </Link>

      <div className="product-info">
        <Link to={`/products/${product._id}`}>
          <h3 className="product-name">{product.name}</h3>
        </Link>
        <ColourSwatches product={product} />
        <div className="product-bottom">
          <span className="product-price">{cardPrice(product, formatPrice)}</span>
          <button
            className="btn-add-to-cart"
            disabled={outOfStock}
            aria-label={outOfStock ? "Sold out" : "Add to cart"}
            onClick={() => {
              if (chooseColour(product)) return;
              addToCart(product);
              addToast(`Added ${product.name} to cart 🛒`, "success");
            }}
          >
            {outOfStock ? "✕" : "+"}
          </button>
        </div>
      </div>
    </div>
  );
}

export function ProductCardSkeleton() {
  return (
    <div className="product-card-skeleton">
      <div className="skeleton skeleton-img" />
      <div className="skeleton-body">
        <div className="skeleton skeleton-line short" />
        <div className="skeleton skeleton-line" />
        <div className="skeleton skeleton-line medium" />
        <div className="skeleton skeleton-price" />
      </div>
    </div>
  );
}

export default ProductCard;
