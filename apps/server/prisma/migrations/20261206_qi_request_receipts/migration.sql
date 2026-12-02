CREATE INDEX "action_logs_qi_request_receipt_idx"
ON "action_logs" ("userId", ("payloadJson"->>'qiRequestId'), "version")
WHERE ("payloadJson"->>'qiRequestId') IS NOT NULL;
