import { NextResponse } from "next/server";

export function handleAdminApiError(error: unknown, fallback = "Đã xảy ra lỗi hệ thống") {
  const msg = error instanceof Error ? error.message : "";
  if (msg === "UNAUTHORIZED") {
    return NextResponse.json({ error: "Vui lòng đăng nhập" }, { status: 401 });
  }
  if (msg === "FORBIDDEN") {
    return NextResponse.json({ error: "Bạn không có quyền truy cập chức năng quản trị" }, { status: 403 });
  }
  console.error("Admin API error:", error);
  return NextResponse.json({ error: fallback }, { status: 500 });
}
