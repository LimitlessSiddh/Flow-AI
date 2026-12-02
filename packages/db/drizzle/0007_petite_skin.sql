PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_game_ratings` (
	`league` text NOT NULL,
	`name_key` text NOT NULL,
	`name` text NOT NULL,
	`team` text DEFAULT '' NOT NULL,
	`position` text,
	`overall` integer NOT NULL,
	`game` text NOT NULL,
	`source` text NOT NULL,
	`updated_at` text NOT NULL,
	PRIMARY KEY(`league`, `source`, `name_key`, `team`)
);
--> statement-breakpoint
INSERT INTO `__new_game_ratings`("league", "name_key", "name", "team", "position", "overall", "game", "source", "updated_at") SELECT "league", "name_key", "name", "team", "position", "overall", "game", "source", "updated_at" FROM `game_ratings`;--> statement-breakpoint
DROP TABLE `game_ratings`;--> statement-breakpoint
ALTER TABLE `__new_game_ratings` RENAME TO `game_ratings`;--> statement-breakpoint
PRAGMA foreign_keys=ON;