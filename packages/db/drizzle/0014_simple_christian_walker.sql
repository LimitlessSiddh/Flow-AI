CREATE TABLE `research` (
	`id` text PRIMARY KEY NOT NULL,
	`claim` text NOT NULL,
	`sport` text NOT NULL,
	`verdict` text NOT NULL,
	`started` text NOT NULL,
	`body` text NOT NULL,
	`origin` text NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `research_bets` (
	`research_id` text NOT NULL,
	`play_id` text NOT NULL,
	`odds` integer,
	`logged_at` text NOT NULL,
	PRIMARY KEY(`research_id`, `play_id`),
	FOREIGN KEY (`research_id`) REFERENCES `research`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `research_updates` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`research_id` text NOT NULL,
	`date` text NOT NULL,
	`who` text NOT NULL,
	`text` text NOT NULL,
	`key` integer DEFAULT false NOT NULL,
	`origin` text NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`research_id`) REFERENCES `research`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `research_updates_research` ON `research_updates` (`research_id`);