export const website = "http://127.0.0.1:8000";

export async function extensionRequest(route, { method = "GET", body, token, signal = AbortSignal.timeout(8000) } = {}) {
  const headers = {};
  if (body) headers["Content-Type"] = "application/json";
  if (token) headers.Authorization = `Extension ${token}`;
  const response = await fetch(`${website}/api/extension/${route}/`, {
    method, headers, body: body ? JSON.stringify(body) : undefined,
    cache: "no-store", credentials: "omit", redirect: "error",
    signal
  });
  return {
    status: response.status,
    data: response.ok || route === "generate" ? await response.json().catch(() => null) : null
  };
}
