import { useCallback } from "react";
import { useNavigate } from "react-router-dom";
import { useToast } from "./useToast";
import { hasColours } from "../utils/colours";

// Quick "Add to bag" buttons (cards, recommendations, wishlist…) can't add a
// product that comes in colours without knowing which one. This sends the
// shopper to the product page to choose. Returns true when it did, so the
// caller stops: if (chooseColour(product)) return;
export function useChooseColour() {
  const navigate = useNavigate();
  const toast = useToast();
  return useCallback(
    (product) => {
      if (!hasColours(product)) return false;
      toast?.addToast?.(`"${product.name}" comes in colours: choose yours`, "info");
      navigate(`/products/${product._id}`);
      return true;
    },
    [navigate, toast],
  );
}
