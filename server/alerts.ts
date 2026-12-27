import { addDays, today, TZ, type DB } from './db.ts'

// Setiap alert ada kunci dedupe, jadi job ini selamat dijalankan berulang kali.
const access = (u: string) => `EXISTS(SELECT 1 FROM memberships m WHERE m.org_id=p.org_id AND m.user_id=${u} AND ((p.visibility='org' AND NOT m.guest) OR m.role='admin' OR p.lead_id=${u} OR EXISTS(SELECT 1 FROM project_members x WHERE x.project_id=p.id AND x.user_id=${u})))`

export async function runAlerts(db: DB, now = new Date()) {
  const d = today(now)
  const send = (kind: string, who: string, text: string, key: string, where: string, params: unknown[]) => db.q(
    `INSERT INTO notifications(org_id,user_id,item_id,kind,text,dedupe)
     SELECT p.org_id, ${who}, i.id, '${kind}', ${text}, '${kind}:'||i.id||':'||${who}||':'||${key}
     FROM items i JOIN projects p ON p.id=i.project_id JOIN statuses s ON s.id=i.status_id
     WHERE NOT p.archived AND s.category<>'done' AND ${who} IS NOT NULL AND ${access(who)} AND ${where}
     ON CONFLICT(dedupe) DO NOTHING`, params)
  // Kerja import yang memang sudah lewat, atau belum disentuh, tidak patut membanjiri orang dengan alert.
  const old = (sql: string) => `NOT EXISTS(SELECT 1 FROM imports m WHERE m.id=i.import_id AND ${sql})`, past = old(`i.due_date<=(m.created_at AT TIME ZONE '${TZ}')::date`)
  const label = `p.key||'-'||i.num||' '||i.title`
  await send('due_soon', 'i.assignee_id', `'Perlu siap esok: '||${label}`, 'i.due_date', `(p.alerts->>'due_soon')::boolean AND i.due_date=$1::date`, [addDays(d, 1)])
  await send('overdue', 'i.assignee_id', `'Sudah lewat: '||${label}`, 'i.due_date', `(p.alerts->>'overdue')::boolean AND i.due_date<$1::date AND ${past}`, [d])
  await send('escalate', 'p.lead_id', `'Lewat dan perlu perhatian ketua: '||${label}`, 'i.due_date',
    `(p.alerts->>'escalate_days')::int>0 AND i.due_date <= $1::date-(p.alerts->>'escalate_days')::int AND p.lead_id IS DISTINCT FROM i.assignee_id AND ${past}`, [d])
  await send('stale', 'i.assignee_id', `'Tiada update sejak '||to_char(i.updated_at AT TIME ZONE '${TZ}','DD/MM')||': '||${label}`, `extract(epoch from i.updated_at)::bigint`,
    `s.category='doing' AND (p.alerts->>'stale_days')::int>0 AND i.updated_at < $1::timestamptz-make_interval(days=>(p.alerts->>'stale_days')::int) AND ${old('i.updated_at<=m.created_at')}`, [now.toISOString()])
  await send('over', 'p.lead_id', `'Masa melebihi anggaran: '||${label}`, 'i.estimate', `coalesce((p.alerts->>'over_time')::boolean,true) AND p.modules ? 'time' AND has_mod(p.org_id,'time') AND i.estimate<(SELECT sum(w.mins) FROM worklogs w WHERE w.item_id=i.id)`, [])
  // Timer yang terlupa dihentikan.
  await db.q(`INSERT INTO notifications(org_id,user_id,item_id,kind,text,dedupe) SELECT p.org_id,t.user_id,i.id,'timer','Timer masih berjalan lebih 10 jam: '||${label},'timer:'||t.org_id||':'||t.user_id||':'||extract(epoch FROM t.started_at)::bigint
     FROM timers t JOIN items i ON i.id=t.item_id JOIN projects p ON p.id=i.project_id WHERE t.started_at<$1::timestamptz-interval '10 hours' AND ${access('t.user_id')} ON CONFLICT(dedupe) DO NOTHING`, [now.toISOString()])
  await db.q(`INSERT INTO notifications(org_id,user_id,kind,text,link,dedupe) SELECT p.org_id,p.lead_id,'sprint','Sprint sudah melepasi tarikh tamat: '||s.name||', '||p.name,'/p/'||p.id||'/sprint','sprint:'||s.id||':'||s.end_date
     FROM sprints s JOIN projects p ON p.id=s.project_id WHERE s.state='active' AND s.end_date<$1::date AND NOT p.archived AND p.modules ? 'sprint' AND p.lead_id IS NOT NULL AND ${access('p.lead_id')} ON CONFLICT(dedupe) DO NOTHING`, [d])
  await db.q(`INSERT INTO notifications(org_id,user_id,kind,text,link,dedupe) SELECT p.org_id,p.lead_id,'release','Versi sudah melepasi tarikh keluar: '||r.name||', '||p.name,'/p/'||p.id||'/release?versi='||r.id,'late-release:'||r.id||':'||r.due_date
     FROM releases r JOIN projects p ON p.id=r.project_id WHERE r.released_on IS NULL AND r.due_date<$1::date AND NOT p.archived AND p.modules ? 'release' AND has_mod(p.org_id,'release') AND p.lead_id IS NOT NULL AND ${access('p.lead_id')} ON CONFLICT(dedupe) DO NOTHING`, [d])
  await db.q(`INSERT INTO notifications(org_id,user_id,kind,text,link,dedupe) SELECT k.org_id,k.user_id,'key','Kunci API akan tamat dalam 7 hari: '||k.name,'/akaun','key:'||k.id FROM api_keys k
     WHERE k.expires_at BETWEEN $1::timestamptz AND $1::timestamptz+interval '7 days' AND k.created_at<k.expires_at-interval '8 days' ON CONFLICT(dedupe) DO NOTHING`, [now.toISOString()])
  // Ringkasan harian: perubahan semalam oleh orang lain pada kerja yang diikuti.
  await db.q(
    `INSERT INTO notifications(org_id,user_id,kind,text,dedupe)
     SELECT p.org_id,f.user_id,'digest',count(*)||' perubahan pada '||count(DISTINCT i.id)||' kerja yang anda ikut semalam','digest:'||p.org_id||':'||f.user_id||':'||$1::text
     FROM activity a JOIN items i ON i.id=a.item_id JOIN projects p ON p.id=i.project_id JOIN followers f ON f.item_id=i.id
     WHERE (a.created_at AT TIME ZONE '${TZ}')::date=$1::date AND a.user_id IS DISTINCT FROM f.user_id AND NOT EXISTS(SELECT 1 FROM memberships g WHERE g.org_id=p.org_id AND g.user_id=f.user_id AND g.guest) AND ${access('f.user_id')}
     GROUP BY p.org_id,f.user_id ON CONFLICT(dedupe) DO NOTHING`, [addDays(d, -1)])
}
