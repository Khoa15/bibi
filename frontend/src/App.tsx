import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Navigate, Outlet, RouterProvider, createBrowserRouter } from "react-router";
import { Sidebar } from "./components/Sidebar";
import { ActivityPage } from "./pages/ActivityPage";
import { AssetsPage } from "./pages/AssetsPage";
import { FanpagesPage } from "./pages/FanpagesPage";
import { IdeasPage } from "./pages/IdeasPage";
import { NotFoundPage } from "./pages/NotFoundPage";
import { ProductFanpages } from "./components/ProductFanpages";
import { ProfileEditor } from "./components/ProfileEditor";
import { ProfileHistory } from "./components/ProfileHistory";
import { PostEditorPage } from "./pages/PostEditorPage";
import { PostsPage } from "./pages/PostsPage";
import { ProductPage } from "./pages/ProductPage";
import { ProductsPage } from "./pages/ProductsPage";
import { SeriesDetailPage, SeriesPage } from "./pages/SeriesPage";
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
          { path: "ideas", element: <IdeasPage /> },
          { path: "series", element: <SeriesPage /> },
          { path: "series/:seriesId", element: <SeriesDetailPage /> },
          { path: "posts", element: <PostsPage /> },
          { path: "posts/:postId", element: <PostEditorPage /> },
          { path: "assets", element: <AssetsPage /> },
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
