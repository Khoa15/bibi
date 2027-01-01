import { Link } from "react-router";

export function NotFoundPage() {
  return (
    <section>
      <h1>Không tìm thấy trang</h1>
      <p>Đường dẫn này không tồn tại trong Bibi.</p>
      <Link to="/products" data-testid="not-found-home">
        Về trang sản phẩm
      </Link>
    </section>
  );
}
