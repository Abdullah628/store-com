import { NextResponse } from 'next/server';
import { revalidateTag, revalidatePath } from 'next/cache';

/**
 * On-demand cache invalidation. The portal backend calls this right
 * after a merchant saves a page so the change shows on the storefront
 * immediately instead of waiting for the ISR window.
 *
 * Lives at /revalidate (NOT /api/revalidate) because on the shop domain
 * nginx proxies /api/* to the backend — this path stays with Next.js.
 *
 * Auth: a shared secret in the `x-revalidate-secret` header, matched
 * against REVALIDATE_SECRET. If the secret isn't configured the route
 * refuses everything (no accidental open endpoint).
 *
 * Body: { tag?: string, path?: string } — revalidates whichever is set.
 */
export async function POST(req: Request) {
  const expected = process.env.REVALIDATE_SECRET || '';
  if (!expected) {
    return NextResponse.json(
      { error: 'Revalidation not configured.' },
      { status: 503 },
    );
  }
  const provided = req.headers.get('x-revalidate-secret') || '';
  if (provided !== expected) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const body = await req.json().catch(() => ({}));
  const tag = typeof body?.tag === 'string' ? body.tag : '';
  const path = typeof body?.path === 'string' ? body.path : '';

  if (tag) revalidateTag(tag);
  if (path) revalidatePath(path);

  return NextResponse.json({ revalidated: true, tag, path });
}
