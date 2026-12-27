import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import NotFound from "@/pages/NotFound";
import { Route, Switch, useLocation } from "wouter";
import { useEffect } from "react";
import { track } from "./lib/track";
import ErrorBoundary from "./components/ErrorBoundary";
import { ThemeProvider } from "./contexts/ThemeContext";
import { CartProvider } from "./contexts/CartContext";
import { WishlistProvider } from "./pages/Wishlist";
import Home from "./pages/Home";
import Products from "./pages/Products";
import FlashSale from "./pages/FlashSale";
import ProductDetail from "./pages/ProductDetail";
import Cart from "./pages/Cart";
import Checkout from "./pages/Checkout";
import OrderConfirmation from "./pages/OrderConfirmation";
import Raffles from "./pages/Raffles";
import SaleEvents from "./pages/SaleEvents";
import Profile from "./pages/Profile";
import OrderDetail from "./pages/OrderDetail";
import AdminDashboard from "./pages/admin/Dashboard";
import AdminProducts from "./pages/admin/Products";
import AdminInquiries from "./pages/admin/Inquiries";
import AdminRaffles from "./pages/admin/Raffles";
import AdminChat from "./pages/admin/Chat";
import AdminOrders from "./pages/admin/Orders";
import Wishlist from "./pages/Wishlist";
import LoyaltyProgram from "./pages/LoyaltyProgram";
import ClearanceSale from "./pages/ClearanceSale";
import ShoeCleaner from "./pages/ShoeCleaner";
import PlayAndWin from "./pages/PlayAndWin";
import UploadPayment from "./pages/UploadPayment";
import InventoryDetail from "./pages/InventoryDetail";
import Invoice from "./pages/Invoice";
import ShippingPolicy from "./pages/ShippingPolicy";
import ReturnsPolicy from "./pages/ReturnsPolicy";
import PrivacyPolicy from "./pages/PrivacyPolicy";
import TermsOfService from "./pages/TermsOfService";
import OrderForm from "./pages/OrderForm";
import Header from "./components/Header";
import FlashBar from "./components/FlashBar";
import XmasBar from "./components/XmasBar";
import Footer from "./components/Footer";
import CartDrawer from "./components/CartDrawer";
import ChatWidget from "./components/ChatWidget";

function Router() {
  const [location] = useLocation();
  const isAdmin = location.startsWith("/admin");
  const isBare = isAdmin || location === "/order" || location === "/upload-payment" || location === "/payment"; // standalone pages: no site header/footer

  // Anonymous page-view analytics (skips admin pages). Product pages carry the
  // item code so "most viewed products" works; /order pages log track_order_view.
  useEffect(() => {
    if (isAdmin) return;
    const ic = location.match(/^\/inventory\/([^/]+)/)?.[1];
    track("page_view", { p: location, ic });
    if (location.startsWith("/order/")) track("track_order_view");
  }, [location, isAdmin]);

  // Scroll to the top on every page change. wouter keeps the previous scroll
  // offset, so opening a product from the grid (or a shared link) was landing
  // mid-page instead of at the shoe. Skip admin, and respect in-page anchors.
  useEffect(() => {
    if (isAdmin) return;
    if (typeof window !== "undefined" && !window.location.hash) window.scrollTo(0, 0);
  }, [location, isAdmin]);

  return (
    <>
      {!isBare && <XmasBar />}
      {!isBare && <FlashBar />}
      {!isBare && <Header />}
      <Switch>
        <Route path={"/"} component={Home} />
        <Route path={"/products"} component={Products} />
        <Route path={"/flash-sale"} component={FlashSale} />
        <Route path={"/clearance"}>{() => <ClearanceSale />}</Route>
        <Route path={"/last-pair-sale"}>{() => <ClearanceSale lastPair />}</Route>
        <Route path={"/christmas"}>{() => <ClearanceSale xmas />}</Route>
        <Route path={"/shoe-cleaner/play-and-win"} component={PlayAndWin} />
        <Route path={"/shoe-cleaner"} component={ShoeCleaner} />
        <Route path={"/upload-payment"} component={UploadPayment} />
        <Route path={"/payment"} component={UploadPayment} />
        <Route path={"/product/:id"} component={ProductDetail} />
        <Route path={"/inventory/:itemCode"} component={InventoryDetail} />
        <Route path={"/cart"} component={Cart} />
        <Route path={"/checkout"} component={Checkout} />
        <Route path={"/order-confirm"} component={OrderConfirmation} />
        <Route path={"/raffles"} component={Raffles} />
        <Route path={"/sale-events"} component={SaleEvents} />
        <Route path={"/profile"} component={Profile} />
        <Route path={"/wishlist"} component={Wishlist} />
        <Route path={"/loyalty"} component={LoyaltyProgram} />
        <Route path={"/order/:id"} component={OrderDetail} />
        <Route path={"/order"} component={OrderForm} />
        <Route path={"/invoice/t/:token"} component={Invoice} />
        <Route path={"/invoice/:orderNumber"} component={Invoice} />
        <Route path={"/admin"} component={AdminDashboard} />
        <Route path={"/admin/products"} component={AdminProducts} />
        <Route path={"/admin/inquiries"} component={AdminInquiries} />
        <Route path={"/admin/raffles"} component={AdminRaffles} />
        <Route path={"/admin/chat"} component={AdminChat} />
        <Route path={"/admin/orders"} component={AdminOrders} />
        <Route path={"/shipping-policy"} component={ShippingPolicy} />
        <Route path={"/returns-policy"} component={ReturnsPolicy} />
        <Route path={"/privacy-policy"} component={PrivacyPolicy} />
        <Route path={"/terms-of-service"} component={TermsOfService} />
        <Route path={"/404"} component={NotFound} />
        <Route component={NotFound} />
      </Switch>
      {!isBare && <Footer />}
      {!isBare && <CartDrawer />}
      {/* ChatWidget hidden: auth is stubbed so chat can never sign in — re-enable after Next.js rebuild */}
    </>
  );
}

function App() {
  return (
    <ErrorBoundary>
      <ThemeProvider defaultTheme="light">
        <CartProvider>
          <WishlistProvider>
          <TooltipProvider>
            <Toaster />
            <Router />
          </TooltipProvider>
          </WishlistProvider>
        </CartProvider>
      </ThemeProvider>
    </ErrorBoundary>
  );
}

export default App;
