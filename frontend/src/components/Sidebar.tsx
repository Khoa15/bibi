import { useQuery } from "@tanstack/react-query";
import { NavLink } from "react-router";
import { api, unwrap } from "../api/client";

export function Sidebar() {
  // Same key as the products page, so both update together after a create, rename, archive or restore.
  const products = useQuery({
    queryKey: ["products", "active"],
    queryFn: () => unwrap(api.GET("/api/products", { params: { query: { archived: false } } })),
  });

  return (
    <aside className="sidebar">
      <div className="brand">Bibi</div>
      <nav aria-label="Chính">
        <NavLink to="/products" end data-testid="nav-products">
          Sản phẩm
        </NavLink>
        {products.data && products.data.length > 0 && (
          <ul className="sidebar-products">
            {products.data.map((product) => (
              <li key={product.id}>
                <NavLink to={`/products/${product.id}`} title={product.name} data-testid="nav-product">
                  {product.name}
                </NavLink>
              </li>
            ))}
          </ul>
        )}
        <NavLink to="/fanpages" data-testid="nav-fanpages">
          Fanpage
        </NavLink>
        <NavLink to="/activity" data-testid="nav-activity">
          Nhật ký
        </NavLink>
        <NavLink to="/settings" data-testid="nav-settings">
          Cài đặt
        </NavLink>
      </nav>
    </aside>
  );
}
