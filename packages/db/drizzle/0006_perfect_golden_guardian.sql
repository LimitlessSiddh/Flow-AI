CREATE TABLE `game_ratings` (
	`league` text NOT NULL,
	`name_key` text NOT NULL,
	`name` text NOT NULL,
	`team` text DEFAULT '' NOT NULL,
	`position` text,
	`overall` integer NOT NULL,
	`game` text NOT NULL,
	`source` text NOT NULL,
	`updated_at` text NOT NULL,
	PRIMARY KEY(`league`, `name_key`, `team`)
);
