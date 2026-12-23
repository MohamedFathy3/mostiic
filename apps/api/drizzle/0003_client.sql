CREATE TABLE `feedback` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`event_id` integer NOT NULL,
	`name` text NOT NULL,
	`rating` integer NOT NULL,
	`comment` text,
	`allow_publish` integer DEFAULT false NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`event_id`) REFERENCES `events`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `feedback_event` ON `feedback` (`event_id`);--> statement-breakpoint
CREATE TABLE `floor_plans` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`event_id` integer NOT NULL,
	`width` integer NOT NULL,
	`height` integer NOT NULL,
	`items` text DEFAULT '[]' NOT NULL,
	`approved_at` integer,
	`approved_by` text,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`event_id`) REFERENCES `events`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `floor_plans_event` ON `floor_plans` (`event_id`);--> statement-breakpoint
ALTER TABLE `client_items` ADD `optional` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `client_items` ADD `chosen` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `events` ADD `proposal_note` text;--> statement-breakpoint
ALTER TABLE `events` ADD `client_token` text;--> statement-breakpoint
ALTER TABLE `events` ADD `share_token` text;--> statement-breakpoint
ALTER TABLE `events` ADD `accepted_at` integer;--> statement-breakpoint
ALTER TABLE `events` ADD `accepted_by` text;--> statement-breakpoint
CREATE UNIQUE INDEX `events_client_token` ON `events` (`client_token`);--> statement-breakpoint
CREATE UNIQUE INDEX `events_share_token` ON `events` (`share_token`);