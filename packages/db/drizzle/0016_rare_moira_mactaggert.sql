CREATE TABLE `climb_log` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`type` text NOT NULL,
	`date` text NOT NULL,
	`stake` integer,
	`pays` integer,
	`result` text,
	`legs` text,
	`note` text,
	`level` integer,
	`amount` integer,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	CONSTRAINT "climb_log_shape" CHECK(case "climb_log"."type"
        when 'bet' then "climb_log"."stake" > 0 and "climb_log"."pays" is not null and "climb_log"."result" in ('open', 'won', 'lost') and "climb_log"."legs" is not null
        when 'cash' then "climb_log"."level" is not null and "climb_log"."amount" is not null
        when 'drop' then "climb_log"."level" is not null
        when 'adjust' then "climb_log"."amount" is not null
        else 0 end)
);
--> statement-breakpoint
CREATE INDEX `climb_log_date` ON `climb_log` (`date`);