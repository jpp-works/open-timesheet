-- Days opened by a rejection: they stay open on every line until submitted again.
ALTER TABLE "TimesheetWeek" ADD COLUMN "reopenedDates" DATE[] NOT NULL DEFAULT ARRAY[]::DATE[];
