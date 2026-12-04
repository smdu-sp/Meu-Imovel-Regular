export async function endAdminSession(request: typeof fetch = fetch) {
  const response = await request("/api/users/logout", {
    method: "POST",
    credentials: "same-origin",
    cache: "no-store",
  });

  // Payload returns 400 when the cookie has already expired or been removed.
  if (!response.ok && response.status !== 400 && response.status !== 401) {
    throw new Error("Não foi possível encerrar a sessão.");
  }
}
