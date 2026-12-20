import { neon } from '@neondatabase/serverless';
import { OAuth2Client } from 'google-auth-library';
import crypto from 'node:crypto';

const sql = neon(process.env.DATABASE_URL);
const GOOGLE_CLIENT_ID = () => String(process.env.GOOGLE_CLIENT_ID || '').trim();
const gc = new OAuth2Client(GOOGLE_CLIENT_ID());
const SECRET = process.env.JWT_SECRET;
const int = v => Math.max(0, Math.min(1e7, parseInt(v) || 0));
const mac = p => crypto.createHmac('sha256', SECRET).update(p).digest('base64url');
const sign = id => { const p = Buffer.from(JSON.stringify({ id, exp: Date.now() + 30 * 864e5 })).toString('base64url'); return p + '.' + mac(p); };
const verify = t => {
  try {
    const [p, s] = (t || '').split('.'); const ok = mac(p);
    if (!s || s.length !== ok.length || !crypto.timingSafeEqual(Buffer.from(s), Buffer.from(ok))) return null;
    const d = JSON.parse(Buffer.from(p, 'base64url')); return d.exp > Date.now() ? d.id : null;
  } catch { return null; }
};
const isFriend = async (x, y) => (await sql`select 1 from friendships where status='accepted' and ((a=${x} and b=${y}) or (a=${y} and b=${x}))`).length > 0;

export default async function handler(req, res) {
  if (req.method === 'GET') return res.status(200).json({ googleClientId: GOOGLE_CLIENT_ID() });
  if (req.method !== 'POST') return res.status(405).json({});
  const { a, ...d } = req.body || {};
  const bad = (c = 400) => res.status(c).json({ error: c });
  try {
    // Client ID công khai, frontend lấy về để hiển thị nút đăng nhập Google
    if (a === 'config') return res.json({ googleClientId: GOOGLE_CLIENT_ID() });
    if (a === 'login') {
      if (!GOOGLE_CLIENT_ID()) return res.status(500).json({ error: 'missing_google_client_id' });
      const t = await gc.verifyIdToken({ idToken: d.cred, audience: GOOGLE_CLIENT_ID() });
      const g = t.getPayload();
      // Người đăng nhập đầu tiên của hệ thống = admin
      const [u] = await sql`insert into users(google_sub,email,gname,role)
        values(${g.sub},${g.email},${g.name || ''}, case when exists(select 1 from users) then 'user' else 'admin' end)
        on conflict(google_sub) do update set email=excluded.email, gname=excluded.gname returning id`;
      return res.json({ token: sign(u.id) });
    }
    const uid = verify((req.headers.authorization || '').slice(7));
    if (!uid) return bad(401);
    const [me] = await sql`select id,name,gname,role,state from users where id=${uid}`;
    if (!me) return bad(401);

    switch (a) {
      case 'me': return res.json({ me: { id: me.id, name: me.name, gname: me.gname, role: me.role }, state: me.state });
      case 'setName': {
        const nm = String(d.name || '').trim().slice(0, 20); if (!nm) return bad();
        await sql`update users set name=${nm} where id=${uid}`; return res.json({ ok: 1 });
      }
      case 'sync': {
        const s = d.state || {}; if (JSON.stringify(s).length > 20000) return bad();
        await sql`update users set state=${JSON.stringify(s)}::jsonb, grade=${int(s.grade)}, xp=${int(s.xp)},
          streak=${int(s.streak)}, last_day=${String(s.last || '').slice(0, 12)}, updated_at=now() where id=${uid}`;
        return res.json({ ok: 1 });
      }
      case 'people': {
        const rows = await sql`select id,name,role,grade,xp,streak,last_day as last,email,state from users where name<>'' order by xp desc limit 500`;
        const admin = me.role === 'admin';
        return res.json({ people: rows.map(r => {
          const p = { id: r.id, name: r.name, role: r.role, grade: r.grade, course: (r.state && r.state.course) || '', xp: r.xp, streak: r.streak, last: r.last };
          if (admin) { p.email = r.email; p.done = r.state.done || {}; p.days = (r.state.days || []).length; }
          return p;
        }) });
      }
      case 'friends': {
        const r = await sql`select a,b,status from friendships where a=${uid} or b=${uid}`;
        return res.json({
          fr: r.filter(x => x.status === 'accepted').map(x => x.a === uid ? x.b : x.a),
          inc: r.filter(x => x.status === 'pending' && x.b === uid).map(x => x.a),
          out: r.filter(x => x.status === 'pending' && x.a === uid).map(x => x.b),
        });
      }
      case 'addFriend': {
        const to = int(d.to); if (!to || to === uid) return bad();
        await sql`insert into friendships(a,b) values(${uid},${to}) on conflict do nothing`; return res.json({ ok: 1 });
      }
      case 'accept': await sql`update friendships set status='accepted' where a=${int(d.from)} and b=${uid} and status='pending'`; return res.json({ ok: 1 });
      case 'reject': await sql`delete from friendships where a=${int(d.from)} and b=${uid} and status='pending'`; return res.json({ ok: 1 });
      case 'msgs': {
        const w = int(d.with), after = int(d.after); if (!(await isFriend(uid, w))) return bad(403);
        const m = await sql`select * from (select id::int as id, from_id as "from", txt from messages
          where ((from_id=${uid} and to_id=${w}) or (from_id=${w} and to_id=${uid})) and id>${after}
          order by id desc limit 100) t order by id`;
        return res.json({ msgs: m });
      }
      case 'send': {
        const to = int(d.to), txt = String(d.txt || '').trim().slice(0, 500);
        if (!txt || !(await isFriend(uid, to))) return bad(403);
        await sql`insert into messages(from_id,to_id,txt) values(${uid},${to},${txt})`; return res.json({ ok: 1 });
      }
      default: return bad();
    }
  } catch (e) { console.error(e); return res.status(500).json({ error: 'server' }); }
}
