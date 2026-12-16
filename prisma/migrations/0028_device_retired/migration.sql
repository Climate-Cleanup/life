-- A retired device (2026-12-16): taken off the place, its readings kept. From this moment the node's status and its
-- alerts leave it out and the oracle refuses its token; the history charts still show what it measured before. Null:
-- in use. Set and cleared by someone who manages the place, POST/DELETE /places/{id}/devices/{deviceId}/retire.
ALTER TABLE "Device" ADD COLUMN "retiredAt" TIMESTAMP(3);
