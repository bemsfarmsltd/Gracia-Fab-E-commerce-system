import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import Navbar from "../components/Navbar";
import Footer from "../components/Footer";
import SEO from "../components/SEO";
import { useAuth } from "../hooks/useAuth";
import "../styles/Orders.css";
import API_URL from "../config";

function MyOrders() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [orders, setOrders] = useState([]);
  const [loading, setLoading] = useState(true);

  const fetchOrders = async () => {
    try {
      const token = localStorage.getItem("token");
      const response = await fetch(`${API_URL}/api/orders/myorders`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await response.json();
      setOrders(data);
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!user) return navigate("/login");
    // Kicks off an async fetch that sets state on completion — not a value
    // derivable at render time.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    fetchOrders();
  }, [user]);

  const formatPrice = (price) =>
    new Intl.NumberFormat("en-NG", {
      style: "currency",
      currency: "NGN",
      minimumFractionDigits: 0,
    }).format(price);

  const statusColor = {
    pending: "#f39c12",
    processing: "#3498db",
    shipped: "#9b59b6",
    delivered: "#27ae60",
    cancelled: "#e74c3c",
  };

  return (
    <>
      <SEO
        title="My Orders"
        description="Track and view your Gracia Fab order history."
        url="/my-orders"
      />
      <Navbar />
      <div className="orders-page" role="main">
        <h1>My Orders 📦</h1>

        {loading ? (
          <p className="orders-loading">Loading your orders... 🌸</p>
        ) : orders.length === 0 ? (
          <div className="orders-empty">
            <p>You haven't placed any orders yet!</p>
            <Link to="/products" className="btn-shop-now">
              Shop Now 🛍️
            </Link>
          </div>
        ) : (
          <div className="orders-list">
            {orders.map((order) => (
              <div key={order._id} className="order-card">
                <div className="order-header">
                  <div>
                    <p className="order-id">
                      Order #{order._id.slice(-8).toUpperCase()}
                    </p>
                    <p className="order-date">
                      {new Date(order.createdAt).toLocaleDateString("en-NG", {
                        year: "numeric",
                        month: "long",
                        day: "numeric",
                      })}
                    </p>
                  </div>
                  <span
                    className="order-status"
                    style={{ backgroundColor: statusColor[order.status] }}
                  >
                    {order.status.toUpperCase()}
                  </span>
                </div>
                {order.refund?.status === "pending" && (
                  <p className="order-refund-note">
                    Refund of ₦{order.refund.amount?.toLocaleString("en-NG")} on its way to your original payment method.
                  </p>
                )}
                {order.refund?.status === "refunded" && (
                  <p className="order-refund-note">
                    Refunded ₦{order.refund.amount?.toLocaleString("en-NG")}. It can take a few working days to show.
                  </p>
                )}

                <div className="order-items-preview">
                  {order.orderItems.map((item, i) => (
                    <img
                      key={i}
                      src={item.image}
                      alt={item.name}
                      className="order-item-thumb"
                      title={item.variantName ? `${item.name} (${item.variantName})` : item.name}
                    />
                  ))}
                  <span className="order-items-count">
                    {order.orderItems.length} item(s)
                  </span>
                </div>

                <div className="order-footer">
                  <span className="order-total">
                    {formatPrice(order.totalPrice)}
                  </span>
                  <Link
                    to={`/order-confirmation/${order._id}`}
                    className="btn-view-order"
                  >
                    View Details
                  </Link>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
      <Footer />
    </>
  );
}

export default MyOrders;
