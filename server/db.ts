import { mkdirSync } from 'node:fs'
import pg from 'pg'
import { PGlite } from '@electric-sql/pglite'

export type DB = {
  q: <T = any>(sql: string, params?: unknown[]) => Promise<T[]>
  tx: <T>(fn: (t: DB) => Promise<T>) => Promise<T>
  close: () => Promise<void>
}

const SCHEMA = `
SELECT pg_advisory_xact_lock(7352711);
CREATE TABLE IF NOT EXISTS orgs(id int GENERATED ALWAYS AS IDENTITY PRIMARY KEY, name text NOT NULL, created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS users(id int GENERATED ALWAYS AS IDENTITY PRIMARY KEY, email text NOT NULL UNIQUE, name text NOT NULL, password_hash text NOT NULL, created_at timestamptz NOT NULL DEFAULT now());
ALTER TABLE users ADD COLUMN IF NOT EXISTS lang text;
CREATE TABLE IF NOT EXISTS memberships(org_id int NOT NULL REFERENCES orgs ON DELETE CASCADE, user_id int NOT NULL REFERENCES users ON DELETE CASCADE, role text NOT NULL CHECK(role IN('admin','member','viewer')), PRIMARY KEY(org_id,user_id));
CREATE TABLE IF NOT EXISTS sessions(token_hash text PRIMARY KEY, user_id int NOT NULL REFERENCES users ON DELETE CASCADE, org_id int NOT NULL REFERENCES orgs ON DELETE CASCADE, expires_at timestamptz NOT NULL);
CREATE TABLE IF NOT EXISTS invites(id int GENERATED ALWAYS AS IDENTITY PRIMARY KEY, token_hash text NOT NULL UNIQUE, org_id int NOT NULL REFERENCES orgs ON DELETE CASCADE, email text NOT NULL, role text NOT NULL, expires_at timestamptz NOT NULL, used_at timestamptz);
CREATE TABLE IF NOT EXISTS projects(id int GENERATED ALWAYS AS IDENTITY PRIMARY KEY, org_id int NOT NULL REFERENCES orgs ON DELETE CASCADE, key text NOT NULL, name text NOT NULL, about text NOT NULL DEFAULT '', color text NOT NULL, item_name text NOT NULL, types jsonb NOT NULL, modules jsonb NOT NULL, default_view text NOT NULL, visibility text NOT NULL CHECK(visibility IN('org','private')), intake boolean NOT NULL DEFAULT false, alerts jsonb NOT NULL, lead_id int REFERENCES users ON DELETE SET NULL, next_num int NOT NULL DEFAULT 1, archived boolean NOT NULL DEFAULT false, created_at timestamptz NOT NULL DEFAULT now(), UNIQUE(org_id,key));
CREATE TABLE IF NOT EXISTS project_members(project_id int NOT NULL REFERENCES projects ON DELETE CASCADE, user_id int NOT NULL REFERENCES users ON DELETE CASCADE, PRIMARY KEY(project_id,user_id));
CREATE TABLE IF NOT EXISTS statuses(id int GENERATED ALWAYS AS IDENTITY PRIMARY KEY, project_id int NOT NULL REFERENCES projects ON DELETE CASCADE, name text NOT NULL, category text NOT NULL CHECK(category IN('todo','doing','done')), position int NOT NULL, needs_approval boolean NOT NULL DEFAULT false, block_self boolean NOT NULL DEFAULT false, approver_id int REFERENCES users ON DELETE SET NULL, next_ids jsonb);
CREATE TABLE IF NOT EXISTS fields(id int GENERATED ALWAYS AS IDENTITY PRIMARY KEY, project_id int NOT NULL REFERENCES projects ON DELETE CASCADE, name text NOT NULL, kind text NOT NULL, options jsonb NOT NULL DEFAULT '[]', required boolean NOT NULL DEFAULT false, position int NOT NULL);
CREATE TABLE IF NOT EXISTS sprints(id int GENERATED ALWAYS AS IDENTITY PRIMARY KEY, project_id int NOT NULL REFERENCES projects ON DELETE CASCADE, name text NOT NULL, goal text NOT NULL DEFAULT '', start_date date, end_date date, state text NOT NULL DEFAULT 'planned' CHECK(state IN('planned','active','closed')));
CREATE UNIQUE INDEX IF NOT EXISTS one_active_sprint ON sprints(project_id) WHERE state='active';
CREATE TABLE IF NOT EXISTS items(id int GENERATED ALWAYS AS IDENTITY PRIMARY KEY, project_id int NOT NULL REFERENCES projects ON DELETE CASCADE, num int NOT NULL, title text NOT NULL, description text NOT NULL DEFAULT '', type text NOT NULL, status_id int NOT NULL REFERENCES statuses, priority int NOT NULL DEFAULT 1, assignee_id int REFERENCES users ON DELETE SET NULL, reporter_id int REFERENCES users ON DELETE SET NULL, parent_id int REFERENCES items ON DELETE CASCADE, sprint_id int REFERENCES sprints ON DELETE SET NULL, start_date date, due_date date, points double precision, labels jsonb NOT NULL DEFAULT '[]', vals jsonb NOT NULL DEFAULT '{}', blocked text, rank double precision NOT NULL, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(), done_at timestamptz, UNIQUE(project_id,num));
CREATE INDEX IF NOT EXISTS items_assignee ON items(assignee_id);
CREATE INDEX IF NOT EXISTS items_due ON items(due_date) WHERE done_at IS NULL;
CREATE INDEX IF NOT EXISTS items_parent ON items(parent_id);
ALTER TABLE orgs ADD COLUMN IF NOT EXISTS weekend jsonb NOT NULL DEFAULT '[0,6]';
CREATE TABLE IF NOT EXISTS holidays(org_id int NOT NULL REFERENCES orgs ON DELETE CASCADE, date date NOT NULL, name text NOT NULL, PRIMARY KEY(org_id,date));
CREATE TABLE IF NOT EXISTS links(from_id int NOT NULL REFERENCES items ON DELETE CASCADE, to_id int NOT NULL REFERENCES items ON DELETE CASCADE, PRIMARY KEY(from_id,to_id), CHECK(from_id<>to_id));
CREATE INDEX IF NOT EXISTS links_to ON links(to_id);
CREATE TABLE IF NOT EXISTS followers(item_id int NOT NULL REFERENCES items ON DELETE CASCADE, user_id int NOT NULL REFERENCES users ON DELETE CASCADE, PRIMARY KEY(item_id,user_id));
CREATE TABLE IF NOT EXISTS comments(id int GENERATED ALWAYS AS IDENTITY PRIMARY KEY, item_id int NOT NULL REFERENCES items ON DELETE CASCADE, user_id int REFERENCES users ON DELETE SET NULL, body text NOT NULL, created_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX IF NOT EXISTS comments_item ON comments(item_id);
CREATE TABLE IF NOT EXISTS activity(id int GENERATED ALWAYS AS IDENTITY PRIMARY KEY, item_id int NOT NULL REFERENCES items ON DELETE CASCADE, user_id int REFERENCES users ON DELETE SET NULL, text text NOT NULL, created_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX IF NOT EXISTS activity_item ON activity(item_id);
CREATE TABLE IF NOT EXISTS approvals(id int GENERATED ALWAYS AS IDENTITY PRIMARY KEY, item_id int NOT NULL REFERENCES items ON DELETE CASCADE, status_id int NOT NULL REFERENCES statuses ON DELETE CASCADE, requested_by int REFERENCES users ON DELETE SET NULL, state text NOT NULL DEFAULT 'pending' CHECK(state IN('pending','approved','rejected','cancelled')), decided_by int REFERENCES users ON DELETE SET NULL, note text NOT NULL DEFAULT '', created_at timestamptz NOT NULL DEFAULT now(), decided_at timestamptz);
CREATE UNIQUE INDEX IF NOT EXISTS one_pending ON approvals(item_id) WHERE state='pending';
CREATE TABLE IF NOT EXISTS rules(id int GENERATED ALWAYS AS IDENTITY PRIMARY KEY, project_id int NOT NULL REFERENCES projects ON DELETE CASCADE, event text NOT NULL CHECK(event IN('created','status')), status_id int REFERENCES statuses ON DELETE CASCADE, action text NOT NULL CHECK(action IN('assign','priority','due_in','comment')), value text NOT NULL, enabled boolean NOT NULL DEFAULT true);
ALTER TABLE rules ADD COLUMN IF NOT EXISTS name text NOT NULL DEFAULT '';
ALTER TABLE rules ADD COLUMN IF NOT EXISTS days int NOT NULL DEFAULT 0;
ALTER TABLE rules ADD COLUMN IF NOT EXISTS conds jsonb NOT NULL DEFAULT '[]';
ALTER TABLE rules ADD COLUMN IF NOT EXISTS acts jsonb;
ALTER TABLE rules ADD COLUMN IF NOT EXISTS by_id int REFERENCES users ON DELETE SET NULL;
ALTER TABLE rules ALTER COLUMN action DROP NOT NULL;
ALTER TABLE rules ALTER COLUMN value DROP NOT NULL;
ALTER TABLE rules DROP CONSTRAINT IF EXISTS rules_event_check;
UPDATE rules SET acts=jsonb_build_array(CASE action WHEN 'assign' THEN jsonb_build_object('kind','assign','who',value::int) WHEN 'priority' THEN jsonb_build_object('kind','priority','value',value::int) WHEN 'due_in' THEN jsonb_build_object('kind','due_in','days',least(value::int,365)) ELSE jsonb_build_object('kind','comment','text',value) END) WHERE acts IS NULL;
CREATE TABLE IF NOT EXISTS rule_runs(id int GENERATED ALWAYS AS IDENTITY PRIMARY KEY, rule_id int NOT NULL REFERENCES rules ON DELETE CASCADE, item_id int NOT NULL REFERENCES items ON DELETE CASCADE, key text, note text, at timestamptz NOT NULL DEFAULT now(), UNIQUE(rule_id,item_id,key));
CREATE INDEX IF NOT EXISTS rule_runs_item ON rule_runs(item_id);
CREATE TABLE IF NOT EXISTS notifications(id int GENERATED ALWAYS AS IDENTITY PRIMARY KEY, org_id int NOT NULL REFERENCES orgs ON DELETE CASCADE, user_id int NOT NULL REFERENCES users ON DELETE CASCADE, item_id int REFERENCES items ON DELETE CASCADE, kind text NOT NULL, text text NOT NULL, dedupe text UNIQUE, read_at timestamptz, created_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX IF NOT EXISTS notif_user ON notifications(user_id,org_id,id);
ALTER TABLE users ADD COLUMN IF NOT EXISTS mail text NOT NULL DEFAULT 'important' CHECK(mail IN('important','all','off'));
ALTER TABLE users ADD COLUMN IF NOT EXISTS mailed_at timestamptz;
ALTER TABLE notifications ADD COLUMN IF NOT EXISTS mailed_at timestamptz;
CREATE INDEX IF NOT EXISTS notif_mail ON notifications(created_at) WHERE mailed_at IS NULL AND read_at IS NULL;
CREATE TABLE IF NOT EXISTS resets(token_hash text PRIMARY KEY, user_id int NOT NULL REFERENCES users ON DELETE CASCADE, org_id int REFERENCES orgs ON DELETE CASCADE, expires_at timestamptz NOT NULL);
CREATE TABLE IF NOT EXISTS outbox(id int GENERATED ALWAYS AS IDENTITY PRIMARY KEY, recipient text NOT NULL, subject text NOT NULL, body text NOT NULL, html text NOT NULL, attempts int NOT NULL DEFAULT 0, next_at timestamptz NOT NULL DEFAULT now(), expires_at timestamptz NOT NULL);
CREATE TABLE IF NOT EXISTS files(id int GENERATED ALWAYS AS IDENTITY PRIMARY KEY, item_id int NOT NULL REFERENCES items ON DELETE CASCADE, user_id int REFERENCES users ON DELETE SET NULL, name text NOT NULL, mime text NOT NULL, size int NOT NULL, key text NOT NULL UNIQUE, created_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX IF NOT EXISTS files_item ON files(item_id);
CREATE TABLE IF NOT EXISTS trash(key text PRIMARY KEY);
CREATE OR REPLACE FUNCTION trash_file() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN INSERT INTO trash VALUES(OLD.key) ON CONFLICT DO NOTHING; RETURN NULL; END $$;
CREATE OR REPLACE TRIGGER files_trash AFTER DELETE ON files FOR EACH ROW EXECUTE FUNCTION trash_file();
DO $$ BEGIN IF to_regclass('docs') IS NULL THEN UPDATE projects SET modules=modules||'["docs"]' WHERE NOT modules ? 'docs'; END IF; END $$;
CREATE TABLE IF NOT EXISTS docs(id int GENERATED ALWAYS AS IDENTITY PRIMARY KEY, project_id int NOT NULL REFERENCES projects ON DELETE CASCADE, parent_id int REFERENCES docs ON DELETE SET NULL, title text NOT NULL, body jsonb NOT NULL, text text NOT NULL DEFAULT '', items int[] NOT NULL DEFAULT '{}', rev int NOT NULL DEFAULT 1, position int NOT NULL DEFAULT 0, created_by int REFERENCES users ON DELETE SET NULL, updated_by int REFERENCES users ON DELETE SET NULL, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(), editing_id int REFERENCES users ON DELETE SET NULL, editing_at timestamptz, gone_at timestamptz);
CREATE INDEX IF NOT EXISTS docs_project ON docs(project_id);
CREATE INDEX IF NOT EXISTS docs_items ON docs USING gin(items);
CREATE TABLE IF NOT EXISTS doc_versions(id int GENERATED ALWAYS AS IDENTITY PRIMARY KEY, doc_id int NOT NULL REFERENCES docs ON DELETE CASCADE, user_id int REFERENCES users ON DELETE SET NULL, title text NOT NULL, body jsonb NOT NULL, fixed boolean NOT NULL DEFAULT false, started timestamptz NOT NULL DEFAULT now(), at timestamptz NOT NULL DEFAULT now());
CREATE INDEX IF NOT EXISTS doc_versions_doc ON doc_versions(doc_id,id);
ALTER TABLE files ADD COLUMN IF NOT EXISTS doc_id int REFERENCES docs ON DELETE CASCADE;
ALTER TABLE files ALTER COLUMN item_id DROP NOT NULL;
CREATE INDEX IF NOT EXISTS files_doc ON files(doc_id) WHERE doc_id IS NOT NULL;
ALTER TABLE users ALTER COLUMN password_hash DROP NOT NULL;
ALTER TABLE users ADD COLUMN IF NOT EXISTS verified_at timestamptz;
ALTER TABLE users ADD COLUMN IF NOT EXISTS handle uuid NOT NULL DEFAULT gen_random_uuid();
ALTER TABLE users ADD COLUMN IF NOT EXISTS theme text;
ALTER TABLE sessions ADD COLUMN IF NOT EXISTS created_at timestamptz NOT NULL DEFAULT now();
CREATE TABLE IF NOT EXISTS identities(provider text NOT NULL, subject text NOT NULL, user_id int NOT NULL REFERENCES users ON DELETE CASCADE, email text NOT NULL, created_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(provider,subject), UNIQUE(provider,user_id));
CREATE TABLE IF NOT EXISTS passkeys(id text PRIMARY KEY, user_id int NOT NULL REFERENCES users ON DELETE CASCADE, public_key text NOT NULL, counter bigint NOT NULL DEFAULT 0, transports jsonb NOT NULL DEFAULT '[]', name text NOT NULL, created_at timestamptz NOT NULL DEFAULT now(), used_at timestamptz);
CREATE INDEX IF NOT EXISTS passkeys_user ON passkeys(user_id);
CREATE TABLE IF NOT EXISTS repeats(id int GENERATED ALWAYS AS IDENTITY PRIMARY KEY, project_id int NOT NULL REFERENCES projects ON DELETE CASCADE, created_by int REFERENCES users ON DELETE SET NULL, rule jsonb NOT NULL, start_date date NOT NULL, until date, lead int NOT NULL DEFAULT 0, length int NOT NULL DEFAULT 1, wait boolean NOT NULL DEFAULT false, template jsonb NOT NULL, last_date date, next_date date, enabled boolean NOT NULL DEFAULT true, error text, created_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX IF NOT EXISTS repeats_project ON repeats(project_id);
ALTER TABLE items ADD COLUMN IF NOT EXISTS repeat_id int REFERENCES repeats ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS items_repeat ON items(repeat_id) WHERE repeat_id IS NOT NULL;
CREATE TABLE IF NOT EXISTS imports(id int GENERATED ALWAYS AS IDENTITY PRIMARY KEY, project_id int NOT NULL REFERENCES projects ON DELETE CASCADE, user_id int REFERENCES users ON DELETE SET NULL, fields jsonb NOT NULL DEFAULT '[]', created_at timestamptz NOT NULL DEFAULT now());
ALTER TABLE items ADD COLUMN IF NOT EXISTS import_id int REFERENCES imports ON DELETE SET NULL;
ALTER TABLE imports ADD COLUMN IF NOT EXISTS statuses jsonb NOT NULL DEFAULT '[]';
ALTER TABLE comments ADD COLUMN IF NOT EXISTS author text;
CREATE INDEX IF NOT EXISTS items_import ON items(import_id) WHERE import_id IS NOT NULL;
ALTER TABLE items ADD COLUMN IF NOT EXISTS estimate int;
CREATE TABLE IF NOT EXISTS worklogs(id int GENERATED ALWAYS AS IDENTITY PRIMARY KEY, item_id int NOT NULL REFERENCES items ON DELETE CASCADE, user_id int REFERENCES users ON DELETE SET NULL, day date NOT NULL, mins int NOT NULL CHECK(mins>0), note text NOT NULL DEFAULT '', created_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX IF NOT EXISTS worklogs_item ON worklogs(item_id); CREATE INDEX IF NOT EXISTS worklogs_user ON worklogs(user_id,day);
CREATE TABLE IF NOT EXISTS timers(org_id int NOT NULL REFERENCES orgs ON DELETE CASCADE, user_id int NOT NULL REFERENCES users ON DELETE CASCADE, item_id int NOT NULL REFERENCES items ON DELETE CASCADE, started_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(org_id,user_id));
CREATE TABLE IF NOT EXISTS releases(id int GENERATED ALWAYS AS IDENTITY PRIMARY KEY, project_id int NOT NULL REFERENCES projects ON DELETE CASCADE, name text NOT NULL, about text NOT NULL DEFAULT '', due_date date, released_on date, notes text NOT NULL DEFAULT '', created_at timestamptz NOT NULL DEFAULT now());
CREATE UNIQUE INDEX IF NOT EXISTS releases_name ON releases(project_id,lower(name));
ALTER TABLE items ADD COLUMN IF NOT EXISTS release_id int REFERENCES releases ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS items_release ON items(release_id) WHERE release_id IS NOT NULL;
ALTER TABLE notifications ADD COLUMN IF NOT EXISTS link text;
ALTER TABLE projects ADD COLUMN IF NOT EXISTS code_moves jsonb;
ALTER TABLE users ADD COLUMN IF NOT EXISTS phone text;
ALTER TABLE users ADD COLUMN IF NOT EXISTS phone_at timestamptz;
ALTER TABLE users ADD COLUMN IF NOT EXISTS wa text NOT NULL DEFAULT 'important' CHECK(wa IN('important','all','off'));
ALTER TABLE users ADD COLUMN IF NOT EXISTS wa_at timestamptz;
ALTER TABLE notifications ADD COLUMN IF NOT EXISTS wa_at timestamptz;
CREATE INDEX IF NOT EXISTS notif_wa ON notifications(created_at) WHERE wa_at IS NULL AND read_at IS NULL;
CREATE TABLE IF NOT EXISTS wa_config(org_id int PRIMARY KEY REFERENCES orgs ON DELETE CASCADE, kind text NOT NULL CHECK(kind IN('wabot','meta')), ident text NOT NULL, token text NOT NULL, mode text NOT NULL CHECK(mode IN('text','template')), template text, langs jsonb NOT NULL DEFAULT '["ms"]', name text, error text, sent_at timestamptz, created_at timestamptz NOT NULL DEFAULT now());
ALTER TABLE notifications ADD COLUMN IF NOT EXISTS tg_at timestamptz;
CREATE INDEX IF NOT EXISTS notif_tg ON notifications(created_at) WHERE tg_at IS NULL AND read_at IS NULL;
CREATE TABLE IF NOT EXISTS tg_config(org_id int PRIMARY KEY REFERENCES orgs ON DELETE CASCADE, token text NOT NULL, bot_id bigint NOT NULL UNIQUE, username text NOT NULL, upd bigint NOT NULL DEFAULT 0, poll_at timestamptz, error text, sent_at timestamptz);
CREATE TABLE IF NOT EXISTS tg_chats(org_id int NOT NULL REFERENCES orgs ON DELETE CASCADE, user_id int NOT NULL REFERENCES users ON DELETE CASCADE, chat_id text NOT NULL, name text NOT NULL, level text NOT NULL DEFAULT 'important' CHECK(level IN('important','all','off')), since timestamptz NOT NULL DEFAULT now(), sent_at timestamptz, PRIMARY KEY(org_id,user_id));
CREATE TABLE IF NOT EXISTS tg_links(token_hash text PRIMARY KEY, org_id int NOT NULL REFERENCES orgs ON DELETE CASCADE, user_id int NOT NULL REFERENCES users ON DELETE CASCADE, expires_at timestamptz NOT NULL);
CREATE TABLE IF NOT EXISTS tg_outbox(id int GENERATED ALWAYS AS IDENTITY PRIMARY KEY, org_id int NOT NULL REFERENCES orgs ON DELETE CASCADE, user_id int NOT NULL REFERENCES users ON DELETE CASCADE, chat_id text NOT NULL, text text NOT NULL, attempts int NOT NULL DEFAULT 0, next_at timestamptz NOT NULL DEFAULT now(), created_at timestamptz NOT NULL DEFAULT now());
ALTER TABLE users ADD COLUMN IF NOT EXISTS push text NOT NULL DEFAULT 'important' CHECK(push IN('important','all','off'));
ALTER TABLE users ADD COLUMN IF NOT EXISTS push_at timestamptz;
ALTER TABLE notifications ADD COLUMN IF NOT EXISTS push_at timestamptz;
CREATE INDEX IF NOT EXISTS notif_push ON notifications(created_at) WHERE push_at IS NULL AND read_at IS NULL;
CREATE TABLE IF NOT EXISTS push_keys(one int PRIMARY KEY DEFAULT 1 CHECK(one=1), pub text NOT NULL, priv text NOT NULL);
CREATE TABLE IF NOT EXISTS push_subs(id int GENERATED ALWAYS AS IDENTITY PRIMARY KEY, session_hash text NOT NULL UNIQUE REFERENCES sessions ON DELETE CASCADE, user_id int NOT NULL REFERENCES users ON DELETE CASCADE, endpoint text NOT NULL UNIQUE, p256dh text NOT NULL, auth text NOT NULL, device text NOT NULL, created_at timestamptz NOT NULL DEFAULT now(), sent_at timestamptz);
ALTER TABLE sessions ADD COLUMN IF NOT EXISTS push_off boolean NOT NULL DEFAULT false;
CREATE INDEX IF NOT EXISTS push_subs_user ON push_subs(user_id);
CREATE TABLE IF NOT EXISTS push_outbox(id int GENERATED ALWAYS AS IDENTITY PRIMARY KEY, sub_id int NOT NULL REFERENCES push_subs ON DELETE CASCADE, body text NOT NULL, attempts int NOT NULL DEFAULT 0, next_at timestamptz NOT NULL DEFAULT now(), created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS mail_config(org_id int PRIMARY KEY REFERENCES orgs ON DELETE CASCADE, host text NOT NULL, port int NOT NULL, login text NOT NULL, secret text NOT NULL, sender text NOT NULL, sender_name text NOT NULL, error text, sent_at timestamptz);
ALTER TABLE outbox ADD COLUMN IF NOT EXISTS org_id int REFERENCES orgs ON DELETE CASCADE;
CREATE TABLE IF NOT EXISTS wa_links(token_hash text PRIMARY KEY, user_id int NOT NULL REFERENCES users ON DELETE CASCADE, org_id int NOT NULL REFERENCES orgs ON DELETE CASCADE, phone text NOT NULL, expires_at timestamptz NOT NULL);
CREATE TABLE IF NOT EXISTS wa_outbox(id int GENERATED ALWAYS AS IDENTITY PRIMARY KEY, org_id int NOT NULL REFERENCES orgs ON DELETE CASCADE, user_id int NOT NULL REFERENCES users ON DELETE CASCADE, phone text NOT NULL, lang text NOT NULL, msg jsonb NOT NULL, attempts int NOT NULL DEFAULT 0, next_at timestamptz NOT NULL DEFAULT now(), created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS repos(id int GENERATED ALWAYS AS IDENTITY PRIMARY KEY, project_id int NOT NULL REFERENCES projects ON DELETE CASCADE, kind text NOT NULL CHECK(kind IN('github','gitlab','bitbucket')), key text NOT NULL UNIQUE, secret text NOT NULL, name text, url text, seen_at timestamptz, error text, user_id int REFERENCES users ON DELETE SET NULL, created_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX IF NOT EXISTS repos_project ON repos(project_id);
CREATE TABLE IF NOT EXISTS code_refs(id int GENERATED ALWAYS AS IDENTITY PRIMARY KEY, repo_id int NOT NULL REFERENCES repos ON DELETE CASCADE, item_id int NOT NULL REFERENCES items ON DELETE CASCADE, kind text NOT NULL CHECK(kind IN('branch','commit','pr')), ref text NOT NULL, title text NOT NULL, url text, state text, author text, at timestamptz NOT NULL DEFAULT now(), UNIQUE(repo_id,item_id,kind,ref));
CREATE INDEX IF NOT EXISTS code_refs_item ON code_refs(item_id);
ALTER TABLE sprints ADD COLUMN IF NOT EXISTS started_at timestamptz; ALTER TABLE sprints ADD COLUMN IF NOT EXISTS closed_at timestamptz;
UPDATE sprints SET started_at=least(now(),coalesce(start_date::timestamptz,now())) WHERE started_at IS NULL AND state<>'planned';
UPDATE sprints SET closed_at=greatest(started_at+interval '1 second',least(now(),coalesce((end_date+1)::timestamptz,now()))) WHERE closed_at IS NULL AND state='closed';
CREATE TABLE IF NOT EXISTS sprint_log(id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, sprint_id int NOT NULL REFERENCES sprints ON DELETE CASCADE, item_id int NOT NULL, at timestamptz NOT NULL DEFAULT now(), here boolean NOT NULL, done boolean NOT NULL, points double precision, estimate int);
CREATE INDEX IF NOT EXISTS sprint_log_sprint ON sprint_log(sprint_id,at);
CREATE OR REPLACE FUNCTION sprint_track() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
  IF TG_OP<>'INSERT' THEN IF OLD.sprint_id IS NOT NULL AND (TG_OP='DELETE' OR NEW.sprint_id IS DISTINCT FROM OLD.sprint_id) THEN
    INSERT INTO sprint_log(sprint_id,item_id,here,done,points,estimate) SELECT s.id,OLD.id,false,OLD.done_at IS NOT NULL,OLD.points,OLD.estimate FROM sprints s WHERE s.id=OLD.sprint_id;
  END IF; END IF;
  IF TG_OP<>'DELETE' THEN IF NEW.sprint_id IS NOT NULL THEN
    IF TG_OP='INSERT' OR (NEW.sprint_id,NEW.points,NEW.estimate,NEW.done_at IS NULL) IS DISTINCT FROM (OLD.sprint_id,OLD.points,OLD.estimate,OLD.done_at IS NULL) THEN
      INSERT INTO sprint_log(sprint_id,item_id,here,done,points,estimate) VALUES(NEW.sprint_id,NEW.id,true,NEW.done_at IS NOT NULL,NEW.points,NEW.estimate);
    END IF;
  END IF; END IF;
  RETURN NULL; END $$;
CREATE OR REPLACE TRIGGER items_sprint AFTER INSERT OR UPDATE OF sprint_id,points,estimate,done_at OR DELETE ON items FOR EACH ROW EXECUTE FUNCTION sprint_track();
WITH x AS (SELECT i.id,i.sprint_id,i.done_at,i.points,i.estimate,s.started_at FROM items i JOIN sprints s ON s.id=i.sprint_id WHERE NOT EXISTS(SELECT 1 FROM sprint_log l WHERE l.sprint_id=i.sprint_id AND l.item_id=i.id))
  INSERT INTO sprint_log(sprint_id,item_id,at,here,done,points,estimate) SELECT sprint_id,id,least(started_at,now(),done_at-interval '1 second'),true,false,points,estimate FROM x UNION ALL SELECT sprint_id,id,done_at,true,true,points,estimate FROM x WHERE done_at IS NOT NULL;
CREATE TABLE IF NOT EXISTS views(id int GENERATED ALWAYS AS IDENTITY PRIMARY KEY, org_id int NOT NULL REFERENCES orgs ON DELETE CASCADE, user_id int REFERENCES users ON DELETE SET NULL, name text NOT NULL, color text NOT NULL, query jsonb NOT NULL, shared boolean NOT NULL DEFAULT false, created_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX IF NOT EXISTS views_org ON views(org_id);
CREATE TABLE IF NOT EXISTS view_pins(view_id int NOT NULL REFERENCES views ON DELETE CASCADE, user_id int NOT NULL REFERENCES users ON DELETE CASCADE, PRIMARY KEY(view_id,user_id));
CREATE TABLE IF NOT EXISTS boards(id int GENERATED ALWAYS AS IDENTITY PRIMARY KEY, org_id int NOT NULL REFERENCES orgs ON DELETE CASCADE, user_id int NOT NULL REFERENCES users ON DELETE CASCADE, name text NOT NULL, cards jsonb NOT NULL, shared boolean NOT NULL DEFAULT false, created_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX IF NOT EXISTS boards_org ON boards(org_id);
CREATE TABLE IF NOT EXISTS tickets(hash text PRIMARY KEY, kind text NOT NULL, data jsonb NOT NULL, tries int NOT NULL DEFAULT 0, expires_at timestamptz NOT NULL);
ALTER TABLE orgs ADD COLUMN IF NOT EXISTS api_who text NOT NULL DEFAULT 'all' CHECK(api_who IN('all','admin','off'));
CREATE TABLE IF NOT EXISTS api_keys(id int GENERATED ALWAYS AS IDENTITY PRIMARY KEY, org_id int NOT NULL REFERENCES orgs ON DELETE CASCADE, user_id int NOT NULL REFERENCES users ON DELETE CASCADE, name text NOT NULL, hash text NOT NULL UNIQUE, tail text NOT NULL, can_write boolean NOT NULL, expires_at timestamptz, used_at timestamptz, created_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX IF NOT EXISTS api_keys_user ON api_keys(user_id,org_id);
CREATE TABLE IF NOT EXISTS webhooks(id int GENERATED ALWAYS AS IDENTITY PRIMARY KEY, org_id int NOT NULL REFERENCES orgs ON DELETE CASCADE, name text NOT NULL, url text NOT NULL, secret text NOT NULL, events jsonb NOT NULL, project_ids jsonb, enabled boolean NOT NULL DEFAULT true, error text, bad_since timestamptz, sent_at timestamptz, created_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX IF NOT EXISTS webhooks_org ON webhooks(org_id) WHERE enabled;
CREATE TABLE IF NOT EXISTS hook_events(id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, org_id int NOT NULL REFERENCES orgs ON DELETE CASCADE, project_id int NOT NULL, item_id int NOT NULL, kind text NOT NULL, data jsonb NOT NULL, actor int, at timestamptz NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS hook_sends(id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, webhook_id int NOT NULL REFERENCES webhooks ON DELETE CASCADE, event text NOT NULL, code text, body text NOT NULL, state text NOT NULL DEFAULT 'wait' CHECK(state IN('wait','ok','bad')), attempts int NOT NULL DEFAULT 0, next_at timestamptz NOT NULL DEFAULT now(), status int, reply text, ms int, created_at timestamptz NOT NULL DEFAULT now(), tried_at timestamptz);
CREATE INDEX IF NOT EXISTS hook_sends_hook ON hook_sends(webhook_id,id); CREATE INDEX IF NOT EXISTS hook_sends_wait ON hook_sends(webhook_id,next_at) WHERE state='wait';
CREATE OR REPLACE FUNCTION hook_track() RETURNS trigger LANGUAGE plpgsql AS $$ DECLARE r record; p record; k text; d jsonb; o jsonb; who int; iid int; pid int;
  skip text[] := ARRAY['id','project_id','num','rank','updated_at','done_at','created_at','reporter_id','repeat_id','import_id']; BEGIN
  IF current_setting('selaras.quiet',true)='1' THEN RETURN NULL; END IF;
  IF TG_OP='DELETE' THEN r := OLD; ELSE r := NEW; END IF;
  IF TG_TABLE_NAME='items' THEN iid := r.id; pid := r.project_id; ELSE iid := r.item_id; SELECT i.project_id INTO pid FROM items i WHERE i.id=iid; END IF;
  SELECT x.org_id,x.key INTO p FROM projects x WHERE x.id=pid;
  IF NOT FOUND OR NOT EXISTS(SELECT 1 FROM webhooks w WHERE w.org_id=p.org_id AND w.enabled) THEN RETURN NULL; END IF;
  IF TG_TABLE_NAME='comments' THEN k := 'comment'; d := jsonb_build_object('id',r.id); who := r.user_id;
  ELSIF TG_TABLE_NAME='approvals' THEN
    IF TG_OP='INSERT' THEN k := 'asked'; who := r.requested_by; ELSIF r.state IN('approved','rejected') AND OLD.state='pending' THEN k := 'decided'; who := r.decided_by; ELSE RETURN NULL; END IF;
    d := jsonb_build_object('id',r.id);
  ELSIF TG_OP='UPDATE' THEN
    k := 'updated'; o := to_jsonb(OLD)-skip; SELECT jsonb_object_agg(e.key,jsonb_build_array(o->e.key,e.value)) INTO d FROM jsonb_each(to_jsonb(NEW)-skip) e WHERE o->e.key IS DISTINCT FROM e.value;
    IF d IS NULL THEN RETURN NULL; END IF;
  ELSE k := CASE WHEN TG_OP='INSERT' THEN 'created' ELSE 'deleted' END; d := jsonb_build_object('code',p.key||'-'||r.num,'title',r.title); who := nullif(current_setting('selaras.user',true),'')::int; END IF;
  INSERT INTO hook_events(org_id,project_id,item_id,kind,data,actor) VALUES(p.org_id,pid,iid,k,d,who);
  RETURN NULL; END $$;
CREATE OR REPLACE TRIGGER items_hook AFTER INSERT OR UPDATE OR DELETE ON items FOR EACH ROW EXECUTE FUNCTION hook_track();
CREATE OR REPLACE TRIGGER comments_hook AFTER INSERT ON comments FOR EACH ROW EXECUTE FUNCTION hook_track();
CREATE OR REPLACE TRIGGER approvals_hook AFTER INSERT OR UPDATE OF state ON approvals FOR EACH ROW EXECUTE FUNCTION hook_track();
CREATE TABLE IF NOT EXISTS billing(one boolean PRIMARY KEY DEFAULT true CHECK(one), enabled boolean NOT NULL DEFAULT false, seller text NOT NULL DEFAULT '');
INSERT INTO billing DEFAULT VALUES ON CONFLICT DO NOTHING;
CREATE TABLE IF NOT EXISTS plans(id int GENERATED ALWAYS AS IDENTITY PRIMARY KEY, name text NOT NULL, month int NOT NULL CHECK(month>=0), year int NOT NULL CHECK(year>=0), people int NOT NULL CHECK(people>0), gb int NOT NULL CHECK(gb>0), free boolean NOT NULL DEFAULT false, active boolean NOT NULL DEFAULT true);
CREATE UNIQUE INDEX IF NOT EXISTS one_free_plan ON plans(free) WHERE free;
INSERT INTO plans(name,month,year,people,gb,free) SELECT * FROM (VALUES('Percuma',0,0,5,1,true),('Team',5900,59000,25,20,false),('Bisnes',19900,199000,100,100,false)) v(a,b,c,d,e,f) WHERE NOT EXISTS(SELECT 1 FROM plans);
ALTER TABLE orgs ADD COLUMN IF NOT EXISTS plan_id int REFERENCES plans;
ALTER TABLE orgs ADD COLUMN IF NOT EXISTS plan_until timestamptz;
ALTER TABLE orgs ADD COLUMN IF NOT EXISTS plan_rate float8 NOT NULL DEFAULT 0;
ALTER TABLE orgs ADD COLUMN IF NOT EXISTS plan_exempt boolean NOT NULL DEFAULT false;
CREATE TABLE IF NOT EXISTS gateways(kind text PRIMARY KEY, conf text NOT NULL, enabled boolean NOT NULL DEFAULT false, sandbox boolean NOT NULL DEFAULT false, updated_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS bills(id int GENERATED ALWAYS AS IDENTITY PRIMARY KEY, ref text NOT NULL UNIQUE, org_id int NOT NULL REFERENCES orgs ON DELETE CASCADE, user_id int REFERENCES users ON DELETE SET NULL, plan_id int NOT NULL REFERENCES plans, cycle text NOT NULL CHECK(cycle IN('month','year')), amount int NOT NULL CHECK(amount>0), title text NOT NULL, payer text NOT NULL, gateway text NOT NULL, sandbox boolean NOT NULL DEFAULT false, gateway_ref text, paid_ref text, state text NOT NULL DEFAULT 'open' CHECK(state IN('open','review','paid','rejected','expired')), note text NOT NULL DEFAULT '', failed_at timestamptz, checked_at timestamptz, created_at timestamptz NOT NULL DEFAULT now(), paid_at timestamptz, from_at timestamptz, until_at timestamptz, by_id int REFERENCES users ON DELETE SET NULL);
ALTER TABLE plans ADD COLUMN IF NOT EXISTS mods text[];
UPDATE plans SET mods=CASE WHEN (SELECT enabled FROM billing) OR EXISTS(SELECT 1 FROM bills) OR NOT(free OR name='Team') THEN ARRAY['time','report','release','repeat','chat','repo','api'] WHEN free THEN '{}'::text[] ELSE ARRAY['time','report','release','repeat'] END WHERE mods IS NULL;
ALTER TABLE plans ALTER COLUMN mods SET DEFAULT '{}';
ALTER TABLE plans ALTER COLUMN mods SET NOT NULL;
CREATE TABLE IF NOT EXISTS mods(key text PRIMARY KEY, month int NOT NULL CHECK(month>=0), year int NOT NULL CHECK(year>=0), active boolean NOT NULL DEFAULT true);
UPDATE plans SET mods=mods||'ai'::text WHERE 'api'=ANY(mods) AND NOT 'ai'=ANY(mods) AND NOT EXISTS(SELECT 1 FROM mods WHERE key='ai');
INSERT INTO mods(key,month,year) VALUES('ai',2900,29000),('time',1900,19000),('report',1500,15000),('release',1500,15000),('repeat',1500,15000),('chat',2900,29000),('repo',2900,29000),('api',2900,29000) ON CONFLICT DO NOTHING;
CREATE TABLE IF NOT EXISTS org_mods(org_id int NOT NULL REFERENCES orgs ON DELETE CASCADE, mod text NOT NULL REFERENCES mods, until timestamptz NOT NULL, rate float8 NOT NULL DEFAULT 0, PRIMARY KEY(org_id,mod));
ALTER TABLE bills ALTER COLUMN plan_id DROP NOT NULL;
ALTER TABLE bills ADD COLUMN IF NOT EXISTS mods jsonb NOT NULL DEFAULT '{}';
-- Ahli sedia ada tidak melihat panduan; hanya yang masuk selepas ini.
ALTER TABLE memberships ADD COLUMN IF NOT EXISTS guide text NOT NULL DEFAULT 'off' CHECK(guide IN('new','list','off'));
ALTER TABLE memberships ALTER COLUMN guide SET DEFAULT 'new';
ALTER TABLE files ADD COLUMN IF NOT EXISTS scan text CHECK(scan IN('wait','ok','bad'));
ALTER TABLE files ADD COLUMN IF NOT EXISTS virus text;
ALTER TABLE files ADD COLUMN IF NOT EXISTS scanned_at timestamptz;
CREATE INDEX IF NOT EXISTS files_scan ON files(id) WHERE scan IS NULL OR scan='wait';
ALTER TABLE orgs ADD COLUMN IF NOT EXISTS held_at timestamptz;
ALTER TABLE orgs ADD COLUMN IF NOT EXISTS held_why text NOT NULL DEFAULT '';
ALTER TABLE orgs ADD COLUMN IF NOT EXISTS seen_at timestamptz;
UPDATE orgs o SET seen_at=(SELECT max(a.created_at) FROM activity a JOIN items i ON i.id=a.item_id JOIN projects p ON p.id=i.project_id WHERE p.org_id=o.id) WHERE seen_at IS NULL;
CREATE TABLE IF NOT EXISTS org_log(id int GENERATED ALWAYS AS IDENTITY PRIMARY KEY, org_id int NOT NULL REFERENCES orgs ON DELETE CASCADE, who text NOT NULL, kind text NOT NULL, data jsonb NOT NULL DEFAULT '{}', at timestamptz NOT NULL DEFAULT now());
CREATE INDEX IF NOT EXISTS org_log_org ON org_log(org_id);
CREATE TABLE IF NOT EXISTS ai_config(org_id int PRIMARY KEY REFERENCES orgs ON DELETE CASCADE, secret text, tail text, model text NOT NULL DEFAULT 'opus', cap int NOT NULL DEFAULT 20, off boolean NOT NULL DEFAULT false, error text);
CREATE TABLE IF NOT EXISTS ai_runs(id int GENERATED ALWAYS AS IDENTITY PRIMARY KEY, org_id int NOT NULL REFERENCES orgs ON DELETE CASCADE, project_id int REFERENCES projects ON DELETE SET NULL, user_id int REFERENCES users ON DELETE SET NULL, mode text NOT NULL, model text NOT NULL, own boolean NOT NULL, state text NOT NULL DEFAULT 'run' CHECK(state IN('run','done','failed')), error text, result jsonb, cost float8 NOT NULL DEFAULT 0, tokens_in int NOT NULL DEFAULT 0, tokens_out int NOT NULL DEFAULT 0, made int NOT NULL DEFAULT 0, created_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX IF NOT EXISTS ai_runs_org ON ai_runs(org_id,created_at);
CREATE INDEX IF NOT EXISTS ai_runs_user ON ai_runs(user_id);
CREATE INDEX IF NOT EXISTS ai_runs_project ON ai_runs(project_id);
CREATE OR REPLACE FUNCTION has_mod(o int, m text) RETURNS boolean LANGUAGE sql STABLE AS $f$ SELECT g.held_at IS NULL AND (NOT b.enabled OR g.plan_exempt OR m=ANY(p.mods) OR EXISTS(SELECT 1 FROM org_mods x WHERE x.org_id=g.id AND x.mod=m AND x.until>now()-interval '7 days')) FROM orgs g CROSS JOIN (SELECT enabled FROM billing LIMIT 1) b LEFT JOIN plans p ON CASE WHEN g.plan_until>now()-interval '7 days' THEN p.id=g.plan_id ELSE p.free END WHERE g.id=o $f$;
ALTER TABLE memberships ADD COLUMN IF NOT EXISTS guest boolean NOT NULL DEFAULT false;
ALTER TABLE invites ADD COLUMN IF NOT EXISTS guest boolean NOT NULL DEFAULT false;
ALTER TABLE invites ADD COLUMN IF NOT EXISTS project_id int REFERENCES projects ON DELETE CASCADE;
ALTER TABLE comments ADD COLUMN IF NOT EXISTS shared boolean NOT NULL DEFAULT false;
ALTER TABLE files ADD COLUMN IF NOT EXISTS shared boolean NOT NULL DEFAULT false;
ALTER TABLE fields ADD COLUMN IF NOT EXISTS shared boolean NOT NULL DEFAULT false;
CREATE TABLE IF NOT EXISTS audit(id int GENERATED ALWAYS AS IDENTITY PRIMARY KEY, org_id int NOT NULL REFERENCES orgs ON DELETE CASCADE, user_id int REFERENCES users ON DELETE SET NULL, who text NOT NULL, kind text NOT NULL, text text NOT NULL, project_id int REFERENCES projects ON DELETE SET NULL, created_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX IF NOT EXISTS audit_org ON audit(org_id,id DESC);
ALTER TABLE users ADD COLUMN IF NOT EXISTS two_on timestamptz;
ALTER TABLE users ADD COLUMN IF NOT EXISTS two_secret text;
ALTER TABLE users ADD COLUMN IF NOT EXISTS two_new text;
ALTER TABLE users ADD COLUMN IF NOT EXISTS two_step bigint NOT NULL DEFAULT 0;
CREATE TABLE IF NOT EXISTS recovery(user_id int NOT NULL REFERENCES users ON DELETE CASCADE, hash text NOT NULL, PRIMARY KEY(user_id,hash));
ALTER TABLE sessions ADD COLUMN IF NOT EXISTS strong boolean NOT NULL DEFAULT false;
ALTER TABLE orgs ADD COLUMN IF NOT EXISTS need_two boolean NOT NULL DEFAULT false;
CREATE TABLE IF NOT EXISTS feeds(id int GENERATED ALWAYS AS IDENTITY PRIMARY KEY, org_id int NOT NULL REFERENCES orgs ON DELETE CASCADE, user_id int NOT NULL REFERENCES users ON DELETE CASCADE, token_hash text NOT NULL UNIQUE, scope text NOT NULL CHECK(scope IN('me','project','all')), project_id int REFERENCES projects ON DELETE CASCADE, span boolean NOT NULL, done boolean NOT NULL, holidays boolean NOT NULL, used_at timestamptz, created_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX IF NOT EXISTS bills_org ON bills(org_id,id DESC);
CREATE INDEX IF NOT EXISTS bills_wait ON bills(state,id DESC) WHERE state IN('open','review');
CREATE INDEX IF NOT EXISTS bills_gate ON bills(gateway,gateway_ref);
`
const DATE = 1082

export async function openDb(url = process.env.DATABASE_URL, dir = process.env.DATA_DIR ?? '.data/pg'): Promise<DB> {
  let db: DB
  if (url) {
    pg.types.setTypeParser(DATE, v => v)
    const pool = new pg.Pool({ connectionString: url })
    // Query di sini kecil dan kerap. JIT hanya menambah ratusan milisaat bila anggaran PostgreSQL tersasar.
    pool.on('connect', c => { c.query('SET jit=off').catch(() => {}) })
    db = {
      q: async (s, p) => (await pool.query(s, p as any[])).rows,
      tx: async fn => {
        const c = await pool.connect()
        const t: DB = { q: async (s, p) => (await c.query(s, p as any[])).rows, tx: f => f(t), close: async () => {} }
        try { await c.query('BEGIN'); const r = await fn(t); await c.query('COMMIT'); return r }
        catch (e) { await c.query('ROLLBACK').catch(() => {}); throw e }
        finally { c.release() }
      },
      close: () => pool.end(),
    }
    await pool.query(SCHEMA)
  } else {
    if (dir !== 'memory://') mkdirSync(dir, { recursive: true })
    const lite = await PGlite.create(dir, { parsers: { [DATE]: (v: string) => v } })
    db = {
      q: async (s, p) => (await lite.query(s, p as any[])).rows as any,
      tx: fn => lite.transaction(async c => {
        const t: DB = { q: async (s, p) => (await c.query(s, p as any[])).rows as any, tx: f => f(t), close: async () => {} }
        return fn(t)
      }) as any,
      close: () => lite.close(),
    }
    await lite.exec(SCHEMA)
  }
  return db
}
export const TZ = process.env.APP_TZ ?? 'Asia/Kuala_Lumpur'
export const today = (now = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(now)
export const addDays = (d: string, n: number) => new Date(Date.parse(d + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10)
