import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { isUnderPath, signInUrl } from "@/shared/lib/auth-redirect";

const ADMIN_SIGN_IN_PATH = "/admin/sign-in";

export default auth((req) => {
  const { pathname, search } = req.nextUrl;
  const user = req.auth?.user;
  // Kèm trang đang mở để đăng nhập xong quay lại đúng chỗ (giữ cả query)
  const current = `${pathname}${search}`;

  if (isUnderPath(pathname, "/admin")) {
    if (pathname === ADMIN_SIGN_IN_PATH) return NextResponse.next();
    if (!user || user.role !== "admin") {
      return NextResponse.redirect(new URL(signInUrl(current, ADMIN_SIGN_IN_PATH), req.nextUrl));
    }
    return NextResponse.next();
  }

  // Các khu còn lại chỉ cần đã đăng nhập; kiểm tra vai trò do layout/page đảm nhiệm
  if (!user) {
    return NextResponse.redirect(new URL(signInUrl(current), req.nextUrl));
  }
  return NextResponse.next();
});

export const config = {
  matcher: [
    "/admin/:path*",
    "/provider/:path*",
    "/booking/:path*",
    "/bookings/:path*",
    "/dashboard/:path*",
    "/profile/:path*",
    "/my-bookings/:path*",
    "/my-hotel-bookings/:path*",
    "/my-restaurant-bookings/:path*",
  ],
};
