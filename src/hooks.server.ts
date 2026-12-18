import { createServerClient } from '@supabase/ssr';
import { PUBLIC_SUPABASE_URL, PUBLIC_SUPABASE_ANON_KEY } from '$env/static/public';
import { redirect, type Handle } from '@sveltejs/kit';
import type { Database } from '$lib/types/database';

export const handle: Handle = async ({ event, resolve }) => {
	// Create Supabase server client
	event.locals.supabase = createServerClient<Database>(
		PUBLIC_SUPABASE_URL,
		PUBLIC_SUPABASE_ANON_KEY,
		{
			cookies: {
				getAll() {
					return event.cookies.getAll();
				},
				setAll(cookiesToSet) {
					cookiesToSet.forEach(({ name, value, options }) => {
						event.cookies.set(name, value, { ...options, path: '/' });
					});
				}
			}
		}
	);

	// Webhook ingestion authenticates with a personal SHA-256 token, not a browser cookie
	if (event.url.pathname.startsWith('/api/inbox')) {
		event.locals.session = null;
		event.locals.userId = null;
		return resolve(event);
	}

	// Fast local JWT verification via WebCrypto/cached JWKS (avoids an Auth server round-trip
	// on every single page load, cutting startup latency significantly).
	const { data: claimsData, error } = await event.locals.supabase.auth.getClaims();
	const userId = typeof claimsData?.claims?.sub === 'string' ? claimsData.claims.sub : null;

	event.locals.userId = userId;
	event.locals.session = null;

	// Public routes that don't require authentication
	const publicRoutes = ['/auth', '/auth/callback', '/auth/logout'];
	const isPublicRoute = publicRoutes.some((route) => event.url.pathname.startsWith(route));

	// Handle expired sessions
	if (error?.message?.includes('expired') || error?.message?.includes('invalid')) {
		if (!isPublicRoute) {
			throw redirect(303, '/auth?error=session_expired');
		}
	}

	// Redirect unauthenticated users to login
	if (!userId && !isPublicRoute) {
		throw redirect(303, '/auth');
	}

	// Redirect authenticated users away from auth pages (except logout)
	if (userId && event.url.pathname.startsWith('/auth') && !event.url.pathname.includes('logout')) {
		throw redirect(303, '/');
	}

	return resolve(event, {
		filterSerializedResponseHeaders(name) {
			return name === 'content-range' || name === 'x-supabase-api-version';
		}
	});
};
