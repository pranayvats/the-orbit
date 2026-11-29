alter table public.orbit_festival_scores
add constraint festival_generated_callsign
check (nickname ~ '^(Nova|Comet|Pulsar|Echo|Beacon|Quasar|Astro|Aster)-[0-9A-F]{4}$');
