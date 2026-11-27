-- Adds onboarding and product-tour progress to profiles.
-- Run once in the Supabase SQL editor. Safe to re-run.
alter table profiles add column if not exists guide_state jsonb;
