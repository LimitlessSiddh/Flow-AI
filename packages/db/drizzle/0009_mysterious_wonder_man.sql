CREATE TABLE `scan_drops` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`scan_id` text NOT NULL,
	`date` text NOT NULL,
	`stage` text NOT NULL,
	`code` text NOT NULL,
	`reason` text NOT NULL,
	`market` text NOT NULL,
	`league` text,
	`game_id` text,
	`subject` text,
	`stat` text,
	`side` text,
	`line` real,
	`signal` integer,
	`last10_hits` integer,
	`last10_games` integer,
	`created_at` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX `scan_drops_date` ON `scan_drops` (`date`,`stage`);--> statement-breakpoint
CREATE INDEX `scan_drops_scan` ON `scan_drops` (`scan_id`);