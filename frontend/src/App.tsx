import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Navigate, Outlet, RouterProvider, createBrowserRouter } from "react-router";
import { Sidebar } from "./components/Sidebar";
import { ActivityPage } from "./pages/ActivityPage";
import { FanpagesPage } from "./pages/FanpagesPage";
import { NotFoundPage } from "./pages/NotFoundPage";
import { ProductFanpages } from "./components/ProductFanpages";
import { ProfileEditor } from "./components/ProfileEditor";
import { ProfileHistory } from "./components/ProfileHistory";
import { ProductPage } from "./pages/ProductPage";
import { ProductsPage } from "./pages/ProductsPage";
import { SettingsPage } from "./pages/SettingsPage";

const queryClient = new QueryClient({
  defaultOptions: {
    queries: { retry: false, refetchOnWindowFocus: true },
  },
});

function Layout() {
  return (
    <div className="shell">
      <Sidebar />
      <main className="content">
        <Outlet />
      </main>
    </div>
  );
}

const router = createBrowserRouter([
  {
    element: <Layout />,
    children: [
      { index: true, element: <Navigate to="/products" replace /> },
      { path: "products", element: <ProductsPage /> },
      {
        path: "products/:id",
        element: <ProductPage />,
        children: [
          { index: true, element: <ProfileEditor /> },
          { path: "fanpages", element: <ProductFanpages /> },
          { path: "versions", element: <ProfileHistory /> },
        ],
      },
      { path: "fanpages", element: <FanpagesPage /> },
      { path: "activity", element: <ActivityPage /> },
      { path: "settings", element: <SettingsPage /> },
      { path: "*", element: <NotFoundPage /> },
    ],
  },
]);

export function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>
  );
}
