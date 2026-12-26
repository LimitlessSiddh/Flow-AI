CREATE TABLE `book_checks` (
	`play_id` text NOT NULL,
	`date` text NOT NULL,
	`book` text NOT NULL,
	`book_title` text NOT NULL,
	`listed` text NOT NULL,
	`checked_at` text NOT NULL,
	PRIMARY KEY(`play_id`, `book`)
);
--> statement-breakpoint
CREATE INDEX `book_checks_date` ON `book_checks` (`date`);