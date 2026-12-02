BEGIN;
CREATE TABLE "sc_matchppo_sessions" (
 "id" UUID PRIMARY KEY DEFAULT gen_random_uuid(),
 "owner_id" UUID NOT NULL REFERENCES "users"("id") ON DELETE RESTRICT,
 "revision" INTEGER NOT NULL DEFAULT 0 CHECK (revision >= 0),
 "status" TEXT NOT NULL DEFAULT 'RUNNING' CHECK (status IN ('RUNNING','REVIEW','COMPLETE')),
 "hour" INTEGER NOT NULL DEFAULT 0 CHECK (hour BETWEEN 0 AND 96),
 "preset" TEXT NOT NULL CHECK (preset IN ('stable-50','dropout-50')),
 "seed" BIGINT NOT NULL CHECK (seed BETWEEN 0 AND 4294967295),
 "review_mode" TEXT NOT NULL CHECK (review_mode IN ('MANUAL','AUTO')),
 "release_id" VARCHAR(128) NOT NULL,
 "snapshot_ref" CHAR(64) NOT NULL CHECK (snapshot_ref ~ '^[a-f0-9]{64}$'),
 "observation_json" JSONB NOT NULL,
 "proposal_json" JSONB,
 "event_sequence" INTEGER NOT NULL DEFAULT 0 CHECK (event_sequence >= 0),
 "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 CONSTRAINT "sc_matchppo_session_state" CHECK ((status='REVIEW')=(proposal_json IS NOT NULL) AND (status='COMPLETE')=(hour=96)),
 CONSTRAINT "sc_matchppo_observation_hour" CHECK (COALESCE((observation_json->>'hour')::integer=hour,false))
);
CREATE INDEX "sc_matchppo_sessions_owner_idx" ON "sc_matchppo_sessions" (owner_id,created_at DESC,id DESC);
CREATE TABLE "sc_matchppo_observations" (
 "session_id" UUID NOT NULL REFERENCES "sc_matchppo_sessions"(id) ON DELETE RESTRICT,
 "hour" INTEGER NOT NULL CHECK (hour BETWEEN 0 AND 96),
 "payload_json" JSONB NOT NULL,
 "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 PRIMARY KEY (session_id,hour)
);
CREATE TABLE "sc_matchppo_events" (
 "session_id" UUID NOT NULL REFERENCES "sc_matchppo_sessions"(id) ON DELETE RESTRICT,
 "sequence" INTEGER NOT NULL CHECK (sequence > 0),
 "event_id" VARCHAR(1024) NOT NULL,
 "hour" INTEGER NOT NULL CHECK (hour BETWEEN 0 AND 96),
 "machine_id" VARCHAR(3),
 "type" VARCHAR(32) NOT NULL CHECK (type IN ('PM_STARTED','PM_COMPLETED','CM_STARTED','CM_COMPLETED','MACHINE_FAILED','SENSOR_LOST','LINE_STOPPED','LINE_RESUMED')),
 "payload_json" JSONB NOT NULL,
 "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 PRIMARY KEY (session_id,sequence)
);
CREATE UNIQUE INDEX "sc_matchppo_events_session_id_event_id_key" ON "sc_matchppo_events"(session_id,event_id);
CREATE INDEX "sc_matchppo_events_machine_idx" ON "sc_matchppo_events"(session_id,machine_id,sequence);
CREATE INDEX "sc_matchppo_events_type_idx" ON "sc_matchppo_events"(session_id,type,sequence);
CREATE TABLE "sc_matchppo_decisions" (
 "session_id" UUID NOT NULL REFERENCES "sc_matchppo_sessions"(id) ON DELETE RESTRICT,
 "revision" INTEGER NOT NULL CHECK (revision > 0),
 "hour" INTEGER NOT NULL CHECK (hour BETWEEN 0 AND 95),
 "actor_id" UUID NOT NULL REFERENCES "users"(id) ON DELETE RESTRICT,
 "source" TEXT NOT NULL CHECK (source IN ('AUTO','APPROVE','OVERRIDE')),
 "proposal_id" VARCHAR(512) NOT NULL,
 "proposed_json" JSONB NOT NULL,
 "selected_json" JSONB NOT NULL,
 "reason" VARCHAR(1000),
 "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 PRIMARY KEY (session_id,revision)
);
CREATE TABLE "sc_matchppo_analyses" (
 "id" UUID PRIMARY KEY DEFAULT gen_random_uuid(),
 "session_id" UUID NOT NULL REFERENCES "sc_matchppo_sessions"(id) ON DELETE RESTRICT,
 "actor_id" UUID NOT NULL REFERENCES "users"(id) ON DELETE RESTRICT,
 "source_revision" INTEGER NOT NULL CHECK (source_revision >= 0),
 "kind" TEXT NOT NULL CHECK (kind IN ('COMPARE','WHAT_IF')),
 "payload_json" JSONB NOT NULL,
 "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "sc_matchppo_analyses_session_idx" ON "sc_matchppo_analyses"(session_id,created_at DESC);
CREATE TABLE "sc_matchppo_receipts" (
 "id" UUID PRIMARY KEY DEFAULT gen_random_uuid(),
 "actor_id" UUID NOT NULL REFERENCES "users"(id) ON DELETE RESTRICT,
 "session_id" UUID NOT NULL REFERENCES "sc_matchppo_sessions"(id) ON DELETE RESTRICT,
 "idempotency_key" VARCHAR(128) NOT NULL,
 "request_hash" CHAR(64) NOT NULL CHECK (request_hash ~ '^[a-f0-9]{64}$'),
 "response_status" INTEGER NOT NULL CHECK (response_status IN (200,201)),
 "response_json" JSONB NOT NULL,
 "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX "sc_matchppo_receipts_actor_id_idempotency_key_key" ON "sc_matchppo_receipts"(actor_id,idempotency_key);
CREATE FUNCTION sc_matchppo_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'SC-MatchPPO history, decisions, analyses and receipts are immutable' USING ERRCODE='23514'; END;
$$;
CREATE TRIGGER sc_matchppo_observations_immutable BEFORE UPDATE OR DELETE ON sc_matchppo_observations FOR EACH ROW EXECUTE FUNCTION sc_matchppo_immutable();
CREATE TRIGGER sc_matchppo_events_immutable BEFORE UPDATE OR DELETE ON sc_matchppo_events FOR EACH ROW EXECUTE FUNCTION sc_matchppo_immutable();
CREATE TRIGGER sc_matchppo_decisions_immutable BEFORE UPDATE OR DELETE ON sc_matchppo_decisions FOR EACH ROW EXECUTE FUNCTION sc_matchppo_immutable();
CREATE TRIGGER sc_matchppo_analyses_immutable BEFORE UPDATE OR DELETE ON sc_matchppo_analyses FOR EACH ROW EXECUTE FUNCTION sc_matchppo_immutable();
CREATE TRIGGER sc_matchppo_receipts_immutable BEFORE UPDATE OR DELETE ON sc_matchppo_receipts FOR EACH ROW EXECUTE FUNCTION sc_matchppo_immutable();
CREATE FUNCTION sc_matchppo_session_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NEW.owner_id<>OLD.owner_id OR NEW.preset<>OLD.preset OR NEW.seed<>OLD.seed OR NEW.review_mode<>OLD.review_mode OR NEW.release_id<>OLD.release_id OR NEW.created_at<>OLD.created_at THEN
   RAISE EXCEPTION 'SC-MatchPPO session provenance is immutable' USING ERRCODE='23514';
 END IF;
 IF OLD.status='COMPLETE' OR NEW.revision<>OLD.revision+1 OR NEW.hour NOT IN (OLD.hour,OLD.hour+1) OR NEW.event_sequence<OLD.event_sequence THEN
   RAISE EXCEPTION 'Invalid SC-MatchPPO session transition' USING ERRCODE='23514';
 END IF;
 IF NEW.hour=OLD.hour AND (OLD.status<>'RUNNING' OR NEW.status<>'REVIEW' OR NEW.snapshot_ref<>OLD.snapshot_ref OR NEW.observation_json<>OLD.observation_json OR NEW.event_sequence<>OLD.event_sequence) THEN
   RAISE EXCEPTION 'Only REVIEW may open without advancing SC-MatchPPO hour' USING ERRCODE='23514';
 END IF;
 IF NEW.hour=OLD.hour+1 AND NEW.status NOT IN ('RUNNING','COMPLETE') THEN
   RAISE EXCEPTION 'Advancing SC-MatchPPO clears the pending proposal' USING ERRCODE='23514';
 END IF;
 IF NEW.hour=OLD.hour+1 AND OLD.review_mode='MANUAL' AND OLD.status<>'REVIEW' THEN
   RAISE EXCEPTION 'Manual SC-MatchPPO sessions require review before dispatch' USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END;
$$;
CREATE TRIGGER sc_matchppo_session_transition BEFORE UPDATE ON sc_matchppo_sessions FOR EACH ROW EXECUTE FUNCTION sc_matchppo_session_guard();
COMMIT;
