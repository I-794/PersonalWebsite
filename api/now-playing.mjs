// What Charlie is playing right now, for the dashboard on the site.
//
// It reads Discord status through Lanyard (https://github.com/Phineas/lanyard), which is free
// and needs no password or token. To turn it on:
//   1. Join the Lanyard Discord server (the link is in its README).
//   2. In Vercel, set LANYARD_USER_ID to your Discord user ID, then redeploy.
// Only a song or a game name is passed on. Your Discord name, ID and status never reach the page.
// Until LANYARD_USER_ID is set this answers 204 and the widget stays hidden.

const json = (body) => new Response(JSON.stringify(body), {
  headers: { "content-type": "application/json", "cache-control": "public, s-maxage=20, stale-while-revalidate=40" },
});

export function pick(data) {
  const s = data?.listening_to_spotify && data.spotify;
  if (s?.song) {
    return { kind: "music", title: s.song, by: s.artist?.replaceAll("; ", ", ") || null, art: s.album_art_url || null, url: s.track_id ? `https://open.spotify.com/track/${s.track_id}` : null };
  }
  const game = data?.activities?.find((a) => a.type === 0 && a.name);
  if (game) {
    const art = game.assets?.large_image;
    return { kind: "game", title: game.name, by: null, url: null, art: /^\d+$/.test(art || "") && game.application_id ? `https://cdn.discordapp.com/app-assets/${game.application_id}/${art}.png` : null };
  }
  return { title: null };
}

export async function GET() {
  const id = process.env.LANYARD_USER_ID;
  if (!/^\d{15,21}$/.test(id || "")) return new Response(null, { status: 204, headers: { "cache-control": "public, s-maxage=300" } });
  try {
    const r = await fetch(`https://api.lanyard.rest/v1/users/${id}`, { signal: AbortSignal.timeout(4000) });
    if (!r.ok) return json({ title: null });
    return json(pick((await r.json()).data));
  } catch {
    return json({ title: null });
  }
}
