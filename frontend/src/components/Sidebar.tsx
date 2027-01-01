import { NavLink } from "react-router";

export function Sidebar() {
  return (
    <aside className="sidebar">
      <div className="brand">Bibi</div>
      <nav aria-label="Chính">
        <NavLink to="/products" data-testid="nav-products">
          Sản phẩm
        </NavLink>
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
