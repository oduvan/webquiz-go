// Whether this browser is logged in as the admin. 'unknown' means there was no
// clear answer, for example because the server is away for a moment.
export type AdminSession = 'valid' | 'none' | 'unknown';

export async function adminSession(): Promise<AdminSession> {
  try {
    const response = await fetch('/api/admin/check-session', { credentials: 'same-origin' });
    if (response.ok) return 'valid';
    return response.status === 401 ? 'none' : 'unknown';
  } catch (error) {
    return 'unknown';
  }
}
