-- Migration: V002__schema_alignment.sql
-- Description: Align existing V001 databases with persistencia-sqlite.md and domain models (Issue #55).
-- Note: Applied idempotently column-by-column by SqliteDbManager::apply_schema_alignment_migrations.

ALTER TABLE disciplines ADD COLUMN code TEXT NOT NULL DEFAULT '';
ALTER TABLE disciplines ADD COLUMN order_index INTEGER NOT NULL DEFAULT 0;

ALTER TABLE subjects ADD COLUMN code TEXT NOT NULL DEFAULT '';
ALTER TABLE subjects ADD COLUMN order_index INTEGER NOT NULL DEFAULT 0;

ALTER TABLE subtopics ADD COLUMN code TEXT NOT NULL DEFAULT '';
ALTER TABLE subtopics ADD COLUMN order_index INTEGER NOT NULL DEFAULT 0;

ALTER TABLE questions ADD COLUMN prompt TEXT NOT NULL DEFAULT '';
ALTER TABLE questions ADD COLUMN statement_format TEXT NOT NULL DEFAULT 'PLAIN_TEXT';
ALTER TABLE questions ADD COLUMN difficulty_source TEXT CHECK (difficulty_source IN ('user', 'ai'));
ALTER TABLE questions ADD COLUMN explanation TEXT NOT NULL DEFAULT '';
ALTER TABLE questions ADD COLUMN tags_json TEXT NOT NULL DEFAULT '[]';
ALTER TABLE questions ADD COLUMN bibliography_reference TEXT;
ALTER TABLE questions ADD COLUMN bibliography_page TEXT;

ALTER TABLE simulations ADD COLUMN correction_timing TEXT NOT NULL DEFAULT 'on_finish' CHECK (correction_timing IN ('after_each_question', 'on_finish'));

ALTER TABLE attempts ADD COLUMN current_question_index INTEGER NOT NULL DEFAULT 0;
ALTER TABLE attempts ADD COLUMN paused_at TEXT;
ALTER TABLE attempts ADD COLUMN result_json TEXT;

ALTER TABLE attempt_responses ADD COLUMN evaluation_json TEXT;

ALTER TABLE answer_revisions ADD COLUMN previous_answer_json TEXT;
ALTER TABLE answer_revisions ADD COLUMN new_answer_json TEXT;
