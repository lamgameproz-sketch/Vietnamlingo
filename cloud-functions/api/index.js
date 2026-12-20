// EdgeOne Makers / Pages – Node.js Cloud Function
// Route: /api  (file: cloud-functions/api/index.js)
import { neon } from '@neondatabase/serverless';
import { OAuth2Client } from 'google-auth-library';
import crypto from 'node:crypto';

const json = (data, status = 200) => new Response(JSON.stringify(data), {
  status,
  headers: { 'Content-Type': 'application/json; charset=utf-8' },
});

export default async function onRequest(context) {
  const request = context.request;
  const env = k => String((context.env && context.env[k]) || process.env[k] || '').trim();
  const googleClientId = () => env('GOOGLE_CLIENT_ID');

  if (request.method === 'GET') return json({ googleClientId: googleClientId() });
  if (request.method !== 'POST') return json({}, 405);

  let body = {};
  try { body = await request.json(); } catch { return json({ error: 400 }, 400); }
  const { a, ...d } = body || {};
  const bad = (c = 400) => json({ error: c }, c);

  try {
    // Client ID công khai, frontend lấy về để hiển thị nút đăng nhập Google
    if (a === 'config') return json({ googleClientId: googleClientId() });

    const databaseUrl = env('DATABASE_URL');
    const secret = env('JWT_SECRET');
    if (!databaseUrl || !secret) return json({ error: 'missing_env' }, 500);

    const sql = neon(databaseUrl);
    const int = v => Math.max(0, Math.min(1e7, parseInt(v) || 0));
    const mac = p => crypto.createHmac('sha256', secret).update(p).digest('base64url');
    const sign = id => { const p = Buffer.from(JSON.stringify({ id, exp: Date.now() + 30 * 864e5 })).toString('base64url'); return p + '.' + mac(p); };
    const verify = t => {
      try {
        const [p, s] = (t || '').split('.'); const ok = mac(p);
        if (!s || s.length !== ok.length || !crypto.timingSafeEqual(Buffer.from(s), Buffer.from(ok))) return null;
        const dd = JSON.parse(Buffer.from(p, 'base64url')); return dd.exp > Date.now() ? dd.id : null;
      } catch { return null; }
    };
    const isFriend = async (x, y) => (await sql`select 1 from friendships where status='accepted' and ((a=${x} and b=${y}) or (a=${y} and b=${x}))`).length > 0;

    if (a === 'login') {
      if (!googleClientId()) return json({ error: 'missing_google_client_id' }, 500);
      const gc = new OAuth2Client(googleClientId());
      const t = await gc.verifyIdToken({ idToken: d.cred, audience: googleClientId() });
      const g = t.getPayload();
      // Người đăng nhập đầu tiên của hệ thống = admin
      const [u] = await sql`insert into users(google_sub,email,gname,role)
        values(${g.sub},${g.email},${g.name || ''}, case when exists(select 1 from users) then 'user' else 'admin' end)
        on conflict(google_sub) do update set email=excluded.email, gname=excluded.gname returning id`;
      return json({ token: sign(u.id) });
    }

    const auth = request.headers.get('authorization') || '';
    const uid = verify(auth.slice(0, 7) === 'Bearer ' ? auth.slice(7) : '');
    if (!uid) return bad(401);
    const [me] = await sql`select id,name,gname,role,state from users where id=${uid}`;
    if (!me) return bad(401);

    switch (a) {
      case 'me': return json({ me: { id: me.id, name: me.name, gname: me.gname, role: me.role }, state: me.state });
      case 'setName': {
        const nm = String(d.name || '').trim().slice(0, 20); if (!nm) return bad();
        await sql`update users set name=${nm} where id=${uid}`; return json({ ok: 1 });
      }
      case 'sync': {
        const s = d.state || {}; if (JSON.stringify(s).length > 20000) return bad();
        await sql`update users set state=${JSON.stringify(s)}::jsonb, grade=${int(s.grade)}, xp=${int(s.xp)},
          streak=${int(s.streak)}, last_day=${String(s.last || '').slice(0, 12)}, updated_at=now() where id=${uid}`;
        return json({ ok: 1 });
      }
      case 'people': {
        const rows = await sql`select id,name,role,grade,xp,streak,last_day as last,email,state from users where name<>'' order by xp desc limit 500`;
        const admin = me.role === 'admin';
        return json({ people: rows.map(r => {
          const p = { id: r.id, name: r.name, role: r.role, grade: r.grade, course: (r.state && r.state.course) || '', xp: r.xp, streak: r.streak, last: r.last };
          if (admin) { p.email = r.email; p.done = r.state.done || {}; p.days = (r.state.days || []).length; }
          return p;
        }) });
      }
      case 'friends': {
        const r = await sql`select a,b,status from friendships where a=${uid} or b=${uid}`;
        return json({
          fr: r.filter(x => x.status === 'accepted').map(x => x.a === uid ? x.b : x.a),
          inc: r.filter(x => x.status === 'pending' && x.b === uid).map(x => x.a),
          out: r.filter(x => x.status === 'pending' && x.a === uid).map(x => x.b),
        });
      }
      case 'addFriend': {
        const to = int(d.to); if (!to || to === uid) return bad();
        await sql`insert into friendships(a,b) values(${uid},${to}) on conflict do nothing`; return json({ ok: 1 });
      }
      case 'accept': await sql`update friendships set status='accepted' where a=${int(d.from)} and b=${uid} and status='pending'`; return json({ ok: 1 });
      case 'reject': await sql`delete from friendships where a=${int(d.from)} and b=${uid} and status='pending'`; return json({ ok: 1 });
      case 'msgs': {
        const w = int(d.with), after = int(d.after); if (!(await isFriend(uid, w))) return bad(403);
        const m = await sql`select * from (select id::int as id, from_id as "from", txt from messages
          where ((from_id=${uid} and to_id=${w}) or (from_id=${w} and to_id=${uid})) and id>${after}
          order by id desc limit 100) t order by id`;
        return json({ msgs: m });
      }
      case 'send': {
        const to = int(d.to), txt = String(d.txt || '').trim().slice(0, 500);
        if (!txt || !(await isFriend(uid, to))) return bad(403);
        await sql`insert into messages(from_id,to_id,txt) values(${uid},${to},${txt})`; return json({ ok: 1 });
      }
      default: return bad();
    }
  } catch (e) { console.error(e); return json({ error: 'server' }, 500); }
}
