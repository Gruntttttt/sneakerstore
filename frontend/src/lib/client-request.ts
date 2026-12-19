export class RequestError extends Error {
  constructor(message: string, readonly status?: number) {
    super(message);
  }
}

export async function requestJson<T>(url: string, options?: RequestInit): Promise<T> {
  let response;
  try { response = await fetch(url, options); }
  catch { throw new RequestError("Không thể kết nối máy chủ. Vui lòng thử lại."); }
  const data = await response.json().catch(() => null);
  if (response.status === 401) throw new RequestError(data?.error || "Phiên đã hết hạn. Vui lòng đăng nhập lại.", 401);
  if (!response.ok) throw new RequestError(typeof data?.error === "string" ? data.error : "Yêu cầu chưa thực hiện được. Vui lòng thử lại.", response.status);
  if (data === null) throw new RequestError("Máy chủ trả về dữ liệu không hợp lệ.");
  return data as T;
}

export function requestMessage(error: unknown) {
  return error instanceof RequestError ? error.message : "Đã xảy ra lỗi. Vui lòng thử lại.";
}
