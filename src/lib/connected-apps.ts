/** MCP clients a user connected through OAuth. Client-safe. */

export interface ConnectedApp {
	/** The grant id. */
	id: string;
	/** The name the app registered with (unverified). */
	name: string;
	connectedAt: number;
	lastUsedAt: number | null;
}

async function request<T>(url: string, init?: RequestInit): Promise<T> {
	const res = await fetch(url, init);
	const body = (await res.json().catch(() => null)) as { message?: string } | null;
	if (!res.ok) throw new Error(body?.message ?? `Request failed (${res.status})`);
	return body as T;
}

export async function listConnectedApps(): Promise<ConnectedApp[]> {
	return (await request<{ apps: ConnectedApp[] }>('/api/oauth/apps')).apps;
}

export async function disconnectApp(id: string): Promise<void> {
	await request(`/api/oauth/apps/${id}`, { method: 'DELETE' });
}
