-- A person's working time with no value: follows the company working time again from that date.
ALTER TABLE "ScheduleChange" ALTER COLUMN "weeklyHoursTenths" DROP NOT NULL;
